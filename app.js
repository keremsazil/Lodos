const chat = document.getElementById('chat');
const form = document.getElementById('form');
const input = document.getElementById('input');
const sendBtn = document.getElementById('send');
let controller = null;
let chats = [];
let active = null;          // null = henüz kaydedilmemiş yeni sohbet
try {
  chats = JSON.parse(localStorage.getItem('lodos-chats')) || [];
  const old = JSON.parse(localStorage.getItem('lodos'));
  if (old?.length) chats.unshift({ id: Date.now(), title: old[0].content.slice(0, 40), messages: old });
  localStorage.removeItem('lodos');
} catch {}
const save = () => { try { localStorage.setItem('lodos-chats', JSON.stringify(chats)); } catch {} };
save();

// Dosya indirme, ZIP ve PDF
function download(name, data) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data]));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  const crc = data => {
    let c = ~0;
    for (const byte of data) { c ^= byte; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
    return ~c >>> 0;
  };
  const record = fields => {
    const bytes = [];
    fields.forEach(([value, size]) => { for (let i = 0; i < size; i++) bytes.push((value >>> (8 * i)) & 255); });
    return new Uint8Array(bytes);
  };
  let offset = 0;
  files.forEach(f => {
    const name = enc.encode(f.name), data = enc.encode(f.text);
    const info = [[20, 2], [0x800, 2], [0, 2], [0, 2], [33, 2], [crc(data), 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]];
    parts.push(record([[0x04034b50, 4], ...info]), name, data);
    central.push(record([[0x02014b50, 4], [20, 2], ...info, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), name);
    offset += 30 + name.length + data.length;
  });
  const size = central.reduce((n, p) => n + p.length, 0);
  return new Blob([...parts, ...central, record([[0x06054b50, 4], [0, 4], [files.length, 2], [files.length, 2], [size, 4], [offset, 4], [0, 2]])]);
}
// Sayfalar resim olarak çizilir, böylece Türkçe harfler bozulmaz
function makePdf(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext('2d');
  const setFont = () => ctx.font = '26px Arial, sans-serif';
  setFont();
  const lines = [];
  text.replace(/```.*\n?|\*\*|^#+ /gm, '').split('\n').forEach(para => {
    let line = '';
    for (let word of para.split(/(?<= )/)) {
      if (ctx.measureText(line + word).width > 1080 && line) { lines.push(line); line = ''; }
      while (ctx.measureText(word).width > 1080) { lines.push(word.slice(0, 60)); word = word.slice(60); }
      line += word;
    }
    lines.push(line);
  });
  const pages = [];
  for (let i = 0; i < lines.length; i += 42) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1240, 1754);
    ctx.fillStyle = '#000';
    setFont();
    lines.slice(i, i + 42).forEach((line, n) => ctx.fillText(line, 80, 110 + n * 38));
    pages.push(atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]));
  }
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`];
  const stream = (dict, body) => `<< ${dict} /Length ${body.length} >>\nstream\n${body}\nendstream`;
  pages.forEach((jpg, i) => {
    const id = 3 + i * 3;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`,
      stream('', 'q 595 0 0 842 0 0 cm /I Do Q'),
      stream('/Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', jpg));
  });
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((obj, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`; return at; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(pdf, c => c.charCodeAt(0));
}

// Kalın yazı, kod blokları ve indirme düğmeleri. innerHTML kullanılmaz.
function format(el, text) {
  el.textContent = '';
  const files = [];
  const button = (label, action) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'margin:4px 6px 4px 0;font-size:.85rem;padding:5px 12px';
    b.onclick = action;
    return b;
  };
  text.split('```').forEach((part, i) => {
    if (i % 2) {
      const [lang = '', given] = part.split('\n')[0].trim().split(/\s+/);
      const ext = { javascript: 'js', python: 'py', html: 'html', css: 'css', cpp: 'cpp', arduino: 'ino', json: 'json', java: 'java' }[lang.toLowerCase()] || 'txt';
      let name = given?.replace(/[\\/:*?"<>|]/g, '_') || `dosya${files.length + 1}.${ext}`;
      if (files.some(f => f.name === name)) name = `${files.length + 1}-${name}`;
      const code = part.replace(/^[^\n]*\n/, '');
      files.push({ name, text: code });
      const pre = document.createElement('pre');
      pre.style.cssText = 'background:var(--surface);padding:12px 16px;border-radius:10px;overflow-x:auto;margin:8px 0;white-space:pre';
      pre.textContent = code;
      el.append(pre, button('⬇ ' + name, () => download(name, code)));
      return;
    }
    part.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/).forEach(piece => {
      const tag = /^\*\*.+\*\*$/.test(piece) ? 'strong' : /^`.+`$/.test(piece) ? 'code' : '';
      if (!tag) return el.append(piece);
      const node = document.createElement(tag);
      node.textContent = tag === 'strong' ? piece.slice(2, -2) : piece.slice(1, -1);
      el.append(node);
    });
  });
  if (text === '…') return el.append(text);
  const bar = document.createElement('div');
  bar.append(button('PDF indir', () => download('lodos.pdf', makePdf(text))));
  if (files.length > 1) bar.append(button('Projeyi ZIP indir', () => download('proje.zip', makeZip(files))));
  el.append(bar);
}

function add(role, text) {
  chat.querySelector('.empty')?.remove();
  const el = document.createElement('div');
  el.className = 'msg ' + role;
  if (role === 'assistant') format(el, text);
  else el.textContent = text;
  chat.append(el);
  chat.scrollTop = chat.scrollHeight;
  return el;
}

function render() {
  chat.innerHTML = '';
  if (!active) {
    chat.innerHTML = '<p class="empty"></p>';
    let who = '';
    try { who = localStorage.getItem('lodos-name') || ''; } catch {}
    chat.firstChild.textContent = who ? `Bugün ne yapalım, ${who}?` : 'Bugün ne yapalım?';
  }
  else active.messages.forEach(m => add(m.role, m.content));
  drawList();
  const p = window.projectName?.();
  document.querySelector('header strong').textContent = p ? 'Lodos 77 / ' + p : 'Lodos 77';
}

// Sunucu yok: Groq'a doğrudan tarayıcıdan bağlanılır. Anahtar anahtar.js dosyasından okunur.
async function askGroq(messages, signal) {
  const key = (window.GROQ_API_KEY || '').trim();
  if (!key) return new Response('API anahtarı yok. anahtar.js dosyasına yazıp sayfayı yenileyin.', { status: 401 });
  const system = { role: 'system', content: 'Sen Lodos adlı yardımsever bir yapay zeka asistanısın. Kullanıcının dilinde, açık ve dürüst cevap ver.' };
  const api = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: 'openai/gpt-oss-120b', max_completion_tokens: 4096, messages: [{ role: 'system', content: system.content + ' Bu sitede her kod bloğunun altında indirme, her cevabın altında PDF indirme düğmesi vardır; birden çok dosya ZIP olarak iner. Dosya oluşturamayacağını söyleme. Dosya istenirse içeriği kod bloğunda ver ve açılış satırına dili ve dosya adını yaz (örnek: ```html index.html). Proje istenirse tüm dosyaları eksiksiz ver. PDF istenirse içeriği düz yazı olarak yaz ve PDF indir düğmesini söyle.' + (window.extraSystem?.() || '') }, ...messages], stream: true })
  });
  if (!api.ok) return new Response(`API hatası (${api.status}). anahtar.js dosyasındaki anahtarı kontrol edin.`, { status: api.status });
  let buffer = '';
  const toText = new TransformStream({
    transform(chunk, out) {
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
        const text = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content;
        if (text) out.enqueue(text);
      }
    }
  });
  return new Response(api.body.pipeThrough(new TextDecoderStream()).pipeThrough(toText).pipeThrough(new TextEncoderStream()));
}

// Sol menü
document.head.insertAdjacentHTML('beforeend', `<style>
body{padding-left:260px} #new{display:none}
aside{position:fixed;inset:0 auto 0 0;width:260px;display:flex;flex-direction:column;gap:2px;padding:12px;background:var(--surface);overflow-y:auto}
aside button{background:none;color:inherit;text-align:left;padding:8px 10px;flex:none}
aside button:hover:enabled, aside .on{background:var(--user)}
aside button:disabled{opacity:.5;cursor:default}
aside small{float:right}
aside h2{font-size:.85rem;margin:16px 10px 4px;opacity:.7}
aside input{font:inherit;color:inherit;background:var(--bg);border:0;border-radius:8px;padding:8px 10px}
.row{display:flex} .row button:first-child{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
#menu{display:none}
@media (max-width:760px){body{padding-left:0} aside{display:none;z-index:2} body.open aside{display:flex}
#menu{display:block;position:fixed;top:12px;right:12px;z-index:3}}
</style>`);
document.body.insertAdjacentHTML('beforeend', `<button id="menu" aria-label="Menü">☰</button>
<aside><button id="yeni">＋ Yeni</button><button id="ara">⌕ Ara</button>
<input id="query" placeholder="Sohbet ara" aria-label="Sohbet ara" hidden>
${['▤ Projeler', '▥ Kitaplığınız', '‹› Code', '✦ Keşfet', '⚯ Eklentiler'].map((t, i) => `<button data-p="${i}">${t}</button>`).join('')}
<h2>Sohbetler</h2><div id="list"></div></aside>`);
const $ = id => document.getElementById(id);

function open(c) {
  controller?.abort();
  controller = null;
  sendBtn.textContent = 'Gönder';
  document.getElementById('panel')?.remove();
  active = c;
  document.body.classList.remove('open');
  render();
}

function drawList() {
  const q = $('query').value.toLocaleLowerCase('tr');
  $('list').textContent = '';
  chats.filter(c => c.title.toLocaleLowerCase('tr').includes(q)).forEach(c => {
    const row = document.createElement('div');
    row.className = 'row';
    const name = document.createElement('button');
    name.textContent = c.title;
    if (c === active) name.className = 'on';
    name.onclick = () => open(c);
    const del = document.createElement('button');
    del.textContent = '×';
    del.title = 'Sohbeti sil';
    del.onclick = () => {
      if (del.textContent === '×') return void (del.textContent = 'Sil?');
      chats = chats.filter(x => x !== c);
      save();
      if (c === active) open(null);
      else drawList();
    };
    row.append(name, del);
    $('list').append(row);
  });
}

$('yeni').onclick = () => open(null);
$('menu').onclick = () => document.body.classList.toggle('open');
$('ara').onclick = () => {
  $('query').hidden = !$('query').hidden;
  $('query').value = '';
  $('query').focus();
  drawList();
};
$('query').oninput = drawList;

form.onsubmit = async e => {
  e.preventDefault();
  if (controller) return controller.abort();
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  const isNew = !active;
  const current = active || { id: Date.now(), title: text.slice(0, 40), messages: [], project: window.currentProject?.() };
  active = current;
  if (isNew) chats.unshift(current);
  add('user', text);
  drawList();
  const history = [...current.messages, { role: 'user', content: text }];
  const out = add('assistant', '…');
  const mine = controller = new AbortController();
  sendBtn.textContent = 'Durdur';
  let answer = '';
  try {
    const res = await askGroq(history, controller.signal);
    if (!res.ok) throw new Error(await res.text());
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      answer += decoder.decode(value, { stream: true });
      format(out, answer);
      chat.scrollTop = chat.scrollHeight;
    }
  } catch (err) {
    if (err.name !== 'AbortError') out.textContent = err.message;
  }
  if (answer) current.messages = [...history, { role: 'assistant', content: answer }];
  else {
    if (active === current) input.value = text;
    if (isNew) chats = chats.filter(x => x !== current);
    if (isNew && active === current) active = null;
  }
  save();
  drawList();
  if (answer) window.onAnswer?.(answer);
  if (controller === mine) {
    controller = null;
    sendBtn.textContent = 'Gönder';
  }
};

input.onkeydown = e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (!controller) form.requestSubmit();
  }
};
render();

// Kar: yağar, giriş kutusunda birikir, fareyle kartopu yapılıp atılır
// Mevsim tarihten bulunur. Denemek için adrese ?mevsim=bahar, yaz, guz ya da kis ekleyin.
const seasonNow = () => ['kis', 'kis', 'bahar', 'bahar', 'bahar', 'yaz', 'yaz', 'yaz', 'guz', 'guz', 'guz', 'kis'][new Date().getMonth()];
let forced = new URLSearchParams(location.search).get('mevsim');
try { forced = forced || localStorage.getItem('lodos-season'); } catch {}
const season = forced || seasonNow();
const startSeason = seasonNow();
setInterval(() => { if (!forced && seasonNow() !== startSeason) location.reload(); }, 3600000);
document.head.insertAdjacentHTML('beforeend', '<style>body:has(.empty) main{flex:none;margin-top:22vh;overflow:visible} body:has(.empty) .empty{margin:0}</style>');

(() => {
  if (season !== 'kis') return;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none';
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  const resize = () => { canvas.width = innerWidth; canvas.height = innerHeight; };
  addEventListener('resize', resize);
  resize();

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const flakes = Array.from({ length: calm ? 0 : 160 }, () => ({
    x: Math.random() * innerWidth, y: Math.random() * innerHeight,
    r: 0.6 + Math.random() * 1.8, phase: Math.random() * 6.28
  }));
  const W = 6, MAX = 18;              // yığın dilim genişliği ve en fazla yüksekliği
  const pile = new Array(400).fill(6);
  const balls = [];
  let held = null;

  const box = () => form.getBoundingClientRect();
  const columns = b => Math.min(pile.length, Math.floor((b.width - 16) / W));
  function addSnow(b, x, amount, spread) {
    const c = Math.floor((x - b.left - 8) / W);
    for (let i = -spread; i <= spread; i++) {
      const k = c + i;
      if (k >= 0 && k < columns(b)) pile[k] = Math.min(MAX, pile[k] + amount * (1 - Math.abs(i) / (spread + 1)));
    }
  }
  function scoop(x, y) {
    const b = box();
    const c = Math.floor((x - b.left - 8) / W);
    if (c < 0 || c >= columns(b) || y > b.top + 6 || y < b.top - pile[c] - 14) return 0;
    let got = 0;
    for (let k = Math.max(0, c - 3); k <= Math.min(columns(b) - 1, c + 3); k++) {
      got += pile[k];
      pile[k] = 0;
    }
    return got;
  }
  const grow = got => { held.r = Math.min(30, Math.sqrt(held.r * held.r + got * 1.6)); };

  addEventListener('pointerdown', e => {
    if (e.target.closest('button, input, aside, #panel')) return;
    // Duran bir kartopu tekrar alınabilir
    let ball = [...balls].reverse().find(s => Math.hypot(s.x - e.clientX, s.y - e.clientY) < s.r + 6);
    if (!ball) {
      const got = scoop(e.clientX, e.clientY);
      if (got < 1) return;
      held = ball = { x: e.clientX, y: e.clientY, r: 4 };
      grow(got);
      balls.push(ball);
    }
    e.preventDefault();
    balls.push(...balls.splice(balls.indexOf(ball), 1));
    ball.on = null;
    held = Object.assign(ball, { x: e.clientX, y: e.clientY, vx: 0, vy: 0, time: e.timeStamp });
  });
  addEventListener('pointermove', e => {
    if (!held) return;
    const dt = Math.max(e.timeStamp - held.time, 8) / 1000;
    held.vx = (e.clientX - held.x) / dt;
    held.vy = (e.clientY - held.y) / dt;
    held.x = e.clientX;
    held.y = e.clientY;
    held.time = e.timeStamp;
    grow(scoop(e.clientX, e.clientY));
  });
  const release = e => {
    if (held && e.timeStamp - held.time > 100) held.vx = held.vy = 0;
    held = null;
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);

  const dot = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill(); };
  let last = performance.now();
  requestAnimationFrame(function draw(now) {
    const dt = Math.min(now - last, 50) / 1000;
    last = now;
    const b = box();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = dark.matches ? '#e8eeee' : '#8fb7c4';

    for (const f of flakes) {
      const before = f.y;
      f.y += (12 + f.r * 18) * dt;
      f.x += Math.sin(now / 1000 + f.phase) * 10 * dt;
      const landed = before < b.top && f.y >= b.top && f.x > b.left + 8 && f.x < b.right - 8;
      if (landed) addSnow(b, f.x, f.r * 1.6, 4);
      if (landed || f.y > canvas.height) { f.y = -5; f.x = Math.random() * canvas.width; }
      dot(f.x, f.y, f.r);
    }

    // Kutunun üstündeki yığın
    const n = columns(b);
    ctx.beginPath();
    ctx.moveTo(b.left + 8, b.top + 2);
    for (let i = 0; i < n; i++) {
      const h = (pile[i] + (pile[i - 1] ?? pile[i]) + (pile[i + 1] ?? pile[i])) / 3;
      ctx.lineTo(b.left + 8 + (i + 0.5) * W, b.top + 2 - h);
    }
    ctx.lineTo(b.left + 8 + n * W, b.top + 2);
    ctx.fill();

    // Alttakiler önce işlensin ki üst üste dizilebilsinler
    balls.sort((p, q) => q.y - p.y);
    for (let i = 0; i < balls.length; i++) {
      const s = balls[i];
      if (s === held) continue;
      const bottom = s.y + s.r;
      s.vy += 1400 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.on = null;
      const under = balls.find(o => o !== s && o !== held && o.y > s.y && Math.abs(o.x - s.x) < o.r * 0.9
        && bottom <= o.y - o.r * 0.7 + 6 && s.y + s.r >= o.y - o.r * 0.7);
      const onBox = s.x > b.left && s.x < b.right && bottom <= b.top + 4 && s.y + s.r >= b.top;
      if (under && s.vy < 900) {
        Object.assign(s, { on: under, x: under.x, y: under.y - under.r * 0.7 - s.r, vx: 0, vy: 0 });
      } else if (onBox) {
        if (s.vy < 600) { s.y = b.top - s.r; s.vy = 0; s.vx *= 0.9; }
        else { addSnow(b, s.x, s.r / 2, 6); balls.splice(i--, 1); }
      } else if (s.y > canvas.height + 30 || s.x < -30 || s.x > canvas.width + 30) {
        balls.splice(i--, 1);
      }
    }
    for (const s of balls) {
      ctx.fillStyle = dark.matches ? '#e8eeee' : '#8fb7c4';
      dot(s.x, s.y, s.r);
    }
    // Üst üste duran toplar kardan adam olur: yüz ve atkı
    for (const s of balls) {
      if (!s.on || s === held || balls.some(o => o.on === s)) continue;
      const { x, y, r } = s;
      ctx.fillStyle = '#d6453d';
      ctx.fillRect(x - r * 0.8, y + r * 0.7, r * 1.6, r * 0.35);
      ctx.fillRect(x + r * 0.25, y + r * 0.8, r * 0.35, r);
      ctx.fillStyle = '#1c2b2e';
      dot(x - r * 0.35, y - r * 0.25, r * 0.12);
      dot(x + r * 0.35, y - r * 0.25, r * 0.12);
      ctx.fillStyle = '#f08a24';
      ctx.beginPath();
      ctx.moveTo(x, y - r * 0.05);
      ctx.lineTo(x + r * 0.9, y + r * 0.15);
      ctx.lineTo(x, y + r * 0.25);
      ctx.fill();
    }
    requestAnimationFrame(draw);
  });
})();

// İlkbahar, yaz ve sonbahar
(() => {
  if (season === 'kis') return;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none';
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  const resize = () => { canvas.width = innerWidth; canvas.height = innerHeight; };
  addEventListener('resize', resize);
  resize();

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const box = () => form.getBoundingClientRect();
  const dot = (x, y, r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill(); };
  const FLOWER = ['#ff5d8f', '#ffd23f', '#b07cff', '#ff8a3d', '#5ec8ff', '#fff'];
  const LEAF = ['#d9480f', '#f08c00', '#c92a2a', '#e8b004', '#8c5a2b'];
  const spring = season === 'bahar', summer = season === 'yaz', autumn = season === 'guz';

  function flower(x, y, r, color) {
    for (let i = 0; i < 5; i++) dot(x + Math.cos(i * 1.256) * r, y + Math.sin(i * 1.256) * r, r * 0.75, color);
    dot(x, y, r * 0.6, '#f4a300');
  }
  function leaf(x, y, r, color, angle) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.55, angle, 0, 6.28);
    ctx.fill();
  }

  // Arka planda süzülen taç yaprakları, yapraklar ya da ateş böcekleri
  const drift = Array.from({ length: summer ? 35 : autumn ? 28 : 40 }, () => ({
    x: rand(0, innerWidth), y: rand(0, innerHeight), phase: rand(0, 6.28),
    r: autumn ? rand(5, 9) : rand(1.5, 3.5), color: autumn ? pick(LEAF) : spring ? '#ffb3cc' : '#ffe45c'
  }));

  // İlkbahar: kutunun üstünde büyüyen çiçekler
  const flowers = Array.from({ length: spring ? 22 : 0 }, (_, i) => ({
    at: (i + 0.5) / 22, h: rand(12, 30), color: pick(FLOWER), grown: rand(0.3, 1)
  }));
  const bouquets = [];
  // Sonbahar: kutuda biriken ve elde tutulan yapraklar, yanlardaki ağaçlar
  const resting = [];       // at: kutu üzerindeki yeri (0-1)
  const loose = [];         // havadaki yapraklar
  let thrown = 0;
  const crown = Array.from({ length: 140 }, () => {
    const a = rand(0, 6.28), d = Math.sqrt(Math.random());
    return { x: Math.cos(a) * d, y: Math.sin(a) * d * 0.75, color: pick(LEAF), angle: rand(0, 3) };
  });
  // Yaz: plaj topları
  const balls = Array.from({ length: summer ? 3 : 0 }, (_, i) => ({
    x: box().left + box().width * (0.2 + i * 0.3), y: box().top - 40, r: 18 + i * 4, vx: 0, vy: 0, spin: 0
  }));

  let held = null, lastMove = null;
  function collect(x, y) {
    const b = box();
    if (spring) flowers.forEach(f => {
      const fx = b.left + 16 + f.at * (b.width - 32);
      if (held.items.length < 30 && f.grown > 0.7 && Math.hypot(fx - x, b.top - f.h - y) < 14) {
        held.items.push(f.color);
        f.grown = 0;
        f.color = pick(FLOWER);
      }
    });
    if (autumn) for (let i = resting.length - 1; i >= 0; i--) {
      const l = resting[i];
      if (held.items.length < 40 && Math.hypot(b.left + 10 + l.at * (b.width - 20) - x, b.top - l.lift - y) < 22) {
        held.items.push({ color: l.color, r: l.r, dx: rand(-16, 16), dy: rand(-12, 12) });
        resting.splice(i, 1);
      }
    }
  }
  addEventListener('pointerdown', e => {
    if (e.target.closest('button, input, textarea, aside, #panel')) return;
    const x = e.clientX, y = e.clientY;
    if (summer) held = balls.find(o => Math.hypot(o.x - x, o.y - y) < o.r + 6) || null;
    else {
      held = spring && bouquets.find(o => Math.hypot(o.x - x, o.y - y) < 36) || { items: [], x, y };
      collect(x, y);
      if (!held.items.length) held = null;
      else if (spring && !bouquets.includes(held)) bouquets.push(held);
    }
    if (!held) return;
    e.preventDefault();
    Object.assign(held, { x, y, vx: 0, vy: 0 });
    lastMove = { x, y, time: e.timeStamp };
  });
  addEventListener('pointermove', e => {
    if (!held) return;
    const dt = Math.max(e.timeStamp - lastMove.time, 8) / 1000;
    held.vx = (e.clientX - lastMove.x) / dt;
    held.vy = (e.clientY - lastMove.y) / dt;
    held.x = e.clientX;
    held.y = e.clientY;
    lastMove = { x: held.x, y: held.y, time: e.timeStamp };
    if (!summer) collect(held.x, held.y);
  });
  const release = e => {
    if (!held) return;
    if (e.timeStamp - lastMove.time > 100) held.vx = held.vy = 0;
    // Aşağı fırlatılan ya da kutunun altında bırakılan yapraklar ağaçlara gider
    if (autumn) held.items.forEach(l => loose.push({
      ...l, x: held.x + l.dx, y: held.y + l.dy, vx: held.vx * 0.3 + rand(-30, 30),
      vy: held.vy * 0.3, down: held.vy > 150 || held.y > box().top
    }));
    held = null;
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);

  function tree(x, amount) {
    const g = Math.min(1, amount / 40), base = canvas.height, h = 90 + 190 * g;
    const size = 40 + 70 * g;
    ctx.strokeStyle = '#6b4226';
    ctx.lineCap = 'round';
    ctx.lineWidth = 8 + 12 * g;
    ctx.beginPath();
    ctx.moveTo(x, base);
    ctx.lineTo(x, base - h);
    ctx.moveTo(x, base - h * 0.6);
    ctx.lineTo(x - size * 0.6, base - h * 0.9);
    ctx.moveTo(x, base - h * 0.7);
    ctx.lineTo(x + size * 0.6, base - h);
    ctx.stroke();
    crown.slice(0, amount * 2).forEach(l => leaf(x + l.x * size, base - h + l.y * size, 9, l.color, l.angle));
  }

  let last = performance.now();
  requestAnimationFrame(function draw(now) {
    const dt = Math.min(now - last, 50) / 1000;
    last = now;
    const b = box();
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (autumn && thrown) {
      const side = innerWidth > 760 ? 260 : 0;
      tree(side + 80, thrown);
      tree(canvas.width - 90, thrown);
    }
    if (summer) {
      dot(canvas.width - 80, 90, 46, 'rgba(255,200,40,.2)');
      dot(canvas.width - 80, 90, 28, '#ffc928');
    }

    for (const d of drift) {
      const before = d.y;
      d.x += Math.sin(now / 900 + d.phase) * 25 * dt;
      d.y += summer ? Math.cos(now / 1100 + d.phase) * 18 * dt : (15 + d.r * 6) * dt;
      if (autumn && before < b.top && d.y >= b.top && d.x > b.left && d.x < b.right) {
        resting.push({ at: Math.max(0, Math.min(1, (d.x - b.left - 10) / (b.width - 20))), lift: rand(2, 12), r: d.r, color: d.color, angle: rand(-0.5, 0.5) });
        if (resting.length > 90) resting.shift();
        d.y = -10;
      }
      if (d.y > canvas.height + 10) d.y = -10;
      if (autumn) leaf(d.x, d.y, d.r, d.color, Math.sin(now / 600 + d.phase));
      else {
        ctx.globalAlpha = summer ? 0.35 + 0.65 * Math.abs(Math.sin(now / 700 + d.phase)) : 0.8;
        dot(d.x, d.y, d.r, d.color);
        ctx.globalAlpha = 1;
      }
    }

    for (const f of flowers) {
      f.grown = Math.min(1, f.grown + dt / 8);
      const x = b.left + 16 + f.at * (b.width - 32), y = b.top - f.h * f.grown;
      ctx.strokeStyle = '#3fa34d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, b.top);
      ctx.lineTo(x, y);
      ctx.stroke();
      flower(x, y, 5 * f.grown, f.color);
    }
    for (const q of bouquets) {
      if (q !== held) {
        const before = q.y;
        q.vy += 900 * dt;
        q.x = Math.max(20, Math.min(canvas.width - 20, q.x + q.vx * dt));
        q.y += q.vy * dt;
        const floor = before <= b.top - 29 && q.x > b.left && q.x < b.right ? b.top - 30 : canvas.height - 30;
        if (q.y >= floor) Object.assign(q, { y: floor, vx: 0, vy: 0 });
      }
      q.items.forEach((color, i) => {
        const a = i * 2.4, d = 5 * Math.sqrt(i);
        const fx = q.x + Math.cos(a) * d, fy = q.y - 12 + Math.sin(a) * d * 0.7;
        ctx.strokeStyle = '#3fa34d';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(q.x, q.y + 30);
        ctx.lineTo(fx, fy);
        ctx.stroke();
        flower(fx, fy, 5, color);
      });
      ctx.fillStyle = '#e8395f';
      ctx.fillRect(q.x - 9, q.y + 12, 18, 6);
    }

    for (const l of resting) leaf(b.left + 10 + l.at * (b.width - 20), b.top - l.lift, l.r, l.color, l.angle);
    for (let i = loose.length - 1; i >= 0; i--) {
      const l = loose[i], before = l.y;
      l.vy = Math.min(l.vy + 500 * dt, 600);
      l.x += l.vx * dt;
      l.y += l.vy * dt;
      if (!l.down && before <= b.top && l.y >= b.top && l.x > b.left && l.x < b.right) {
        resting.push({ ...l, at: (l.x - b.left - 10) / (b.width - 20), lift: rand(2, 12), angle: rand(-0.5, 0.5) });
        loose.splice(i, 1);
      } else if (l.y > canvas.height) {
        thrown++;
        loose.splice(i, 1);
      } else leaf(l.x, l.y, l.r, l.color, l.x / 30);
    }
    if (autumn && held) held.items.forEach(l => leaf(held.x + l.dx, held.y + l.dy, l.r, l.color, l.dx));

    for (const o of balls) {
      if (o !== held) {
        const before = o.y;
        o.vy += 1100 * dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        const onBox = before + o.r <= b.top + 2 && o.x > b.left && o.x < b.right;
        const floor = (onBox ? b.top : canvas.height) - o.r;
        if (o.y > floor) {
          o.y = floor;
          o.vy = o.vy > 60 ? -o.vy * 0.7 : 0;
          o.vx *= 0.97;
        }
        if (o.x < o.r || o.x > canvas.width - o.r) {
          o.x = Math.max(o.r, Math.min(canvas.width - o.r, o.x));
          o.vx *= -0.8;
        }
      }
      o.spin += o.vx * dt / o.r;
      ['#ff4d4d', '#fff', '#2f9bff', '#fff', '#ffd23f', '#fff'].forEach((color, i) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(o.x, o.y);
        ctx.arc(o.x, o.y, o.r, o.spin + i * 1.047, o.spin + (i + 1) * 1.047);
        ctx.fill();
      });
    }
    requestAnimationFrame(draw);
  });
})();

// Sol menü sayfaları
(() => {
  const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
  let projects = load('lodos-projects', []);
  let selected = load('lodos-project', null);
  const plugins = load('lodos-plugins', {});
  let draft = '<h1>Merhaba!</h1>\n<button onclick="alert(\'Çalışıyor\')">Tıkla</button>';

  document.head.insertAdjacentHTML('beforeend', `<style>
#panel{position:fixed;inset:0 0 0 260px;z-index:1;background:var(--bg);overflow-y:auto;padding:24px}
#panel h1{margin-bottom:16px} #panel button{margin:4px 4px 4px 0}
#panel input,#panel textarea{display:block;width:100%;font:inherit;color:inherit;background:var(--surface);border-radius:10px;padding:10px;margin-bottom:8px;max-height:none}
#panel pre{background:var(--surface);padding:12px;border-radius:10px;overflow:auto;max-height:220px}
#panel iframe{width:100%;height:340px;background:#fff;border:0;border-radius:10px;margin-top:8px}
#panel .card{display:block;width:100%;text-align:left;background:var(--surface);color:inherit;padding:14px}
body.noeff canvas{display:none}
@media (max-width:760px){#panel{left:0;padding-top:64px}}
</style>`);
  document.body.classList.toggle('noeff', !!plugins.noeff);

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const projectOf = () => projects.find(p => p.id === (active ? active.project : selected));
  window.currentProject = () => selected;
  window.projectName = () => projectOf()?.name;
  window.extraSystem = () => {
    const p = projectOf();
    return (p ? `\nProje "${p.name}". Talimat: ${p.text}` : '')
      + (plugins.short ? '\nKısa ve öz cevap ver.' : '')
      + (plugins.english ? '\nKullanıcıya İngilizce öğret: cevabın sonuna kısa bir İngilizce karşılık ve açıklama ekle.' : '');
  };
  window.onAnswer = text => {
    if (!plugins.speak) return;
    const voice = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, '').replace(/[*`#]/g, ''));
    voice.lang = 'tr-TR';
    speechSynthesis.cancel();
    speechSynthesis.speak(voice);
  };
  const ask = text => {
    open(null);
    input.value = text;
    input.focus();
  };

  const pages = [
    function projectsPage(box) {
      box.append(el('h1', { textContent: 'Projeler' }), el('p', { textContent: 'Seçili projenin talimatı, yeni sohbetlerde kullanılır.' }));
      const name = el('input', { placeholder: 'Proje adı' });
      const text = el('textarea', { placeholder: 'Talimat (örn. Matematik öğretmenim ol)', rows: 3 });
      box.append(name, text, el('button', { textContent: 'Proje ekle', onclick: () => {
        if (!name.value.trim()) return name.focus();
        selected = Date.now();
        projects.push({ id: selected, name: name.value.trim(), text: text.value.trim() });
        store('lodos-projects', projects);
        store('lodos-project', selected);
        open(null);
        input.value = (text.value.trim() || name.value.trim()) + '\n\nBu projeyi hazırla: adımları anlat ve gerekli dosyaların hepsini ver.';
        form.requestSubmit();
      } }));
      projects.forEach(p => box.append(el('div', {},
        el('button', { textContent: (p.id === selected ? '✓ ' : '') + p.name, onclick: () => {
          selected = p.id === selected ? null : p.id;
          store('lodos-project', selected);
          open(null);
        } }),
        el('button', { textContent: 'Sil', onclick: e => {
          if (e.target.textContent === 'Sil') return void (e.target.textContent = 'Emin misin?');
          projects = projects.filter(x => x !== p);
          store('lodos-projects', projects);
          show(0);
        } }))));
    },
    function libraryPage(box) {
      box.append(el('h1', { textContent: 'Kitaplığınız' }));
      const codes = chats.flatMap(c => c.messages.filter(m => m.role === 'assistant').flatMap(m =>
        m.content.split('```').filter((_, i) => i % 2).map(part => ({ title: c.title, code: part.replace(/^[^\n]*\n/, '') }))));
      if (!codes.length) box.append(el('p', { textContent: 'Sohbetlerde yazılan kodlar burada birikir.' }));
      codes.forEach(c => box.append(el('h3', { textContent: c.title }), el('pre', { textContent: c.code }),
        el('button', { textContent: 'Kopyala', onclick: e => navigator.clipboard.writeText(c.code).then(() => e.target.textContent = 'Kopyalandı') }),
        el('button', { textContent: "Code'da aç", onclick: () => { draft = c.code; show(2); } })));
    },
    function codePage(box) {
      const editor = el('textarea', { value: draft, rows: 12, spellcheck: false, oninput: () => draft = editor.value });
      const frame = el('iframe', { title: 'Önizleme' });
      frame.setAttribute('sandbox', 'allow-scripts allow-modals');
      box.append(el('h1', { textContent: 'Code' }), el('p', { textContent: 'HTML, CSS ve JavaScript yazıp çalıştır.' }), editor,
        el('button', { textContent: '▶ Çalıştır', onclick: () => frame.srcdoc = editor.value }),
        el('button', { textContent: "Lodos'a sor", onclick: () => ask('Şu kodu açıkla ve hatalarını düzelt:\n```\n' + draft + '\n```') }),
        frame);
    },
    function explorePage(box) {
      box.append(el('h1', { textContent: 'Keşfet' }));
      ['Bana basit bir yılan oyunu yaz (tek HTML dosyası)', 'Bu haftaki derslerim için çalışma planı yapalım', 'Arduino ile yapabileceğim 5 proje öner',
        'İngilizce konuşma pratiği yapalım', 'Minecraft için yaratıcı yapı fikirleri ver', 'Bana bir bilmece sor']
        .forEach(t => box.append(el('button', { className: 'card', textContent: t, onclick: () => ask(t) })));
    },
    function pluginsPage(box) {
      box.append(el('h1', { textContent: 'Eklentiler' }));
      [['speak', 'Cevapları sesli oku'], ['short', 'Kısa cevap'], ['english', 'İngilizce öğretmeni'], ['noeff', 'Mevsim efektlerini kapat']]
        .forEach(([key, label]) => box.append(el('button', { className: 'card', textContent: (plugins[key] ? '✓ Açık: ' : '○ Kapalı: ') + label, onclick: () => {
          plugins[key] = !plugins[key];
          store('lodos-plugins', plugins);
          document.body.classList.toggle('noeff', !!plugins.noeff);
          if (!plugins.speak) speechSynthesis.cancel();
          show(4);
        } })));
    }
  ];

  // Ayarlar
  const read = key => { try { return localStorage.getItem(key) || ''; } catch { return ''; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  const applySize = () => document.body.style.fontSize = read('lodos-size') || '16px';
  applySize();
  const choice = (label, key, options, after) => {
    const select = el('select', { onchange: () => { write(key, select.value); after(); } },
      ...options.map(([value, text]) => el('option', { value, textContent: text })));
    select.value = read(key) || options[0][0];
    select.style.cssText = 'display:block;margin:4px 0 16px;padding:8px;font:inherit;border-radius:8px';
    return el('label', {}, label, select);
  };
  pages.push(function settingsPage(box) {
    const name = el('input', { value: read('lodos-name'), placeholder: 'Adın', oninput: () => write('lodos-name', name.value.trim()) });
    box.append(el('h1', { textContent: 'Ayarlar' }), el('label', {}, 'Sana nasıl sesleneyim?', name),
      choice('Mevsim', 'lodos-season', [['', 'Otomatik (tarihe göre)'], ['bahar', 'İlkbahar'], ['yaz', 'Yaz'], ['guz', 'Sonbahar'], ['kis', 'Kış']], () => location.reload()),
      choice('Yazı boyutu', 'lodos-size', [['16px', 'Normal'], ['14px', 'Küçük'], ['19px', 'Büyük']], applySize),
      el('button', { textContent: 'Sohbetleri yedekle', onclick: () => download('lodos-sohbetler.json', JSON.stringify(chats, null, 2)) }),
      el('button', { textContent: 'Tüm sohbetleri sil', onclick: e => {
        if (e.target.textContent !== 'Emin misin?') return void (e.target.textContent = 'Emin misin?');
        chats = [];
        save();
        open(null);
      } }),
      el('img', { src: 'logo-tam.png', alt: 'Lodos 77', style: 'display:block;max-width:100%;width:360px;margin-top:24px;border-radius:12px' }));
  });
  const settings = el('button', { id: 'settings', type: 'button', textContent: '⚙ Ayarlar', onclick: () => show(5) });
  settings.style.cssText = 'margin-top:auto;position:sticky;bottom:-12px;background:var(--surface);border-top:1px solid var(--user);border-radius:0';
  document.querySelector('aside').append(settings);

  function show(i) {
    document.getElementById('panel')?.remove();
    document.body.classList.remove('open');
    const box = el('section', { id: 'panel' }, el('button', { textContent: '← Sohbete dön', onclick: () => box.remove() }));
    pages[i](box);
    document.body.append(box);
  }
  document.querySelectorAll('aside [data-p]').forEach(b => b.onclick = () => show(+b.dataset.p));
})();
