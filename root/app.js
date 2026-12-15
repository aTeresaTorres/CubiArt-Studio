'use strict';
/* ============ CUBI ART ============ */
const $ = id => document.getElementById(id);
const R = 250;                      // radio del lienzo en celdas (se puede ampliar)
const BASE = 240;                   // px por celda a 100% de zoom (16.66% => 40px)
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const K = (x, y) => x + ',' + y;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Los colores de la paleta son las hojas en inventario (una sola lista).
const DEF_HOJAS = [['Rojas', '#ff0000'], ['Naranjas', '#ff8c00'], ['Amarillas', '#ffdd00'], ['Verdes', '#1de600'], ['Celestes', '#00bfe8'], ['Moradas', '#a000cc'], ['Negras', '#000000'], ['Blancas', '#ffffff'],
  ['Rosas fuertes', '#ff5c8a'], ['Rosas', '#ff94a5'], ['Duraznos', '#ffcba4'], ['Naranjas oscuras', '#cc5a00'], ['Cafés', '#9a5513'], ['Azules claras', '#a8ecff'], ['Grises', '#c8c8c8']];
 
const S = {
  cells: new Map(), enabled: new Set(), color: '#ffffff', tool: 'paint', zoom: 0.1666, mirror: false,
  name: null, id: null, prices: null, dirty: false, undo: [], redo: [], editHojas: false,
  hojas: DEF_HOJAS.map(([name, hex]) => ({ name, hex })),
  h: 0, s: 0, v: 1
};
 
/* ---------- Persistencia (Supabase, con respaldo en localStorage) ---------- */
const SUPABASE_URL = 'https://ejltetirczsegknskbro.supabase.co';
const SUPABASE_KEY = 'sb_publishable_-YN86m4b2vQ91IRRApX1BA_ykzNNAnU';
const USE_SB = !SUPABASE_URL.startsWith('PEGA') && !SUPABASE_KEY.startsWith('PEGA') && window.supabase;
const sb = USE_SB ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;
 
async function currentUser() {
  const { data: { user } } = await sb.auth.getUser();
  if (user) return user;
  const email = prompt('Escribe tu correo para iniciar sesión (te llegará un enlace):');
  if (!email) throw { silent: true };
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split('#')[0] } });
  if (error) throw error;
  alert('Te enviamos un enlace al correo. Ábrelo, vuelve a esta página e intenta de nuevo.');
  throw { silent: true };
}
 
// --- Respaldo local (se usa solo si aún no pegaste las llaves) ---
const LS = 'cubiart.drawings';
const readLS = () => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch { return []; } };
 
async function saveDrawing(name, data, thumb) {
  if (USE_SB) {
    const user = await currentUser();
    const q = S.id ? sb.from('drawings').update({ name, data, thumb }).eq('id', S.id)
                   : sb.from('drawings').insert({ user_id: user.id, name, data, thumb });
    const { data: r, error } = await q.select('id').single();
    if (error) throw error; return r.id;
  }
  const all = readLS(); const now = new Date().toISOString();
  let it = all.find(d => d.id === S.id) || all.find(d => d.name === name);
  if (!it) { it = { id: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())), created_at: now }; all.push(it); }
  Object.assign(it, { name, data, thumb, updated_at: now });
  localStorage.setItem(LS, JSON.stringify(all)); return it.id;
}
async function loadDrawing(id) {
  if (USE_SB) { const { data, error } = await sb.from('drawings').select('data').eq('id', id).single(); if (error) throw error; return data.data; }
  const d = readLS().find(x => x.id === id); return d ? d.data : null;
}
async function listDrawings() {
  if (USE_SB) { await currentUser(); const { data, error } = await sb.from('drawings').select('id,name,thumb,updated_at').order('updated_at', { ascending: false }); if (error) throw error; return data; }
  return readLS().map(({ id, name, thumb, updated_at }) => ({ id, name, thumb, updated_at }));
}
 
/* ---------- Inventario de hojas (= paleta): por usuario, NO va dentro del .cub ---------- */
const LSH = 'cubiart.hojas';
const localHojas = () => { try { const l = JSON.parse(localStorage.getItem(LSH)); return Array.isArray(l) && l.length ? l : null; } catch { return null; } };
let hTimer = 0;
function hojasChanged() { localStorage.setItem(LSH, JSON.stringify(S.hojas)); ui(); clearTimeout(hTimer); hTimer = setTimeout(pushHojas, 600); }
async function pushHojas() {                       // sube el inventario a la tabla `hojas` (solo si hay sesión)
  if (!USE_SB) return; const { data: { user } } = await sb.auth.getUser(); if (!user) return;
  let r = await sb.from('hojas').delete().eq('user_id', user.id); if (r.error) return fail(r.error);
  r = await sb.from('hojas').insert(S.hojas.map((h, i) => ({ user_id: user.id, name: h.name, hex: h.hex, position: i }))); if (r.error) fail(r.error);
}
async function pullHojas() {                       // baja el inventario; si la nube está vacía, sube el local
  if (!USE_SB) return; const { data: { user } } = await sb.auth.getUser(); if (!user) return;
  const { data, error } = await sb.from('hojas').select('name,hex').order('position'); if (error) return fail(error);
  if (data.length) { S.hojas = data.map(({ name, hex }) => ({ name, hex })); localStorage.setItem(LSH, JSON.stringify(S.hojas)); ui(); } else pushHojas();
}
if (USE_SB) sb.auth.onAuthStateChange(() => setTimeout(pullHojas, 0));
const fail = e => { if (!(e && e.silent)) alert('Error con la base de datos: ' + ((e && e.message) || e)); };
 
/* ---------- Geometría y estado ---------- */
const sc = $('scroller'), cv = $('cv'), ctx = cv.getContext('2d'), sp = $('spacer');
const cellPx = () => BASE * S.zoom;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ux = cx => S.mirror ? -(cx + 1) : cx;           // coordenada horizontal en unidades de celda (con espejo)
const colOf = u => S.mirror ? Math.floor(-u) : Math.floor(u);
 
function recalc() {
  S.enabled = new Set([K(0, 0)]);                      // celda inicial siempre habilitada
  for (const k of S.cells.keys()) { const [x, y] = k.split(',').map(Number); for (const [dx, dy] of DIRS) S.enabled.add(K(x + dx, y + dy)); }
}
const snap = () => [...S.cells];
function restore(a) { S.cells = new Map(a); recalc(); }
function changed() { S.dirty = true; recalc(); ui(); redraw(); }
 
function sizeSpacer() { sp.style.width = sp.style.height = 2 * R * cellPx() + 'px'; }
function centerU(u, v) { const s = cellPx(); sc.scrollLeft = R * s + u * s - sc.clientWidth / 2; sc.scrollTop = R * s + v * s - sc.clientHeight / 2; }
function centerCell(cx, cy) { centerU(ux(cx) + .5, cy + .5); }
function setZoom(z, mx = sc.clientWidth / 2, my = sc.clientHeight / 2) {
  z = clamp(z, 0.04, 1); const s0 = cellPx();
  const u = (sc.scrollLeft + mx - R * s0) / s0, v = (sc.scrollTop + my - R * s0) / s0;
  S.zoom = z; sizeSpacer(); const s = cellPx();
  sc.scrollLeft = R * s + u * s - mx; sc.scrollTop = R * s + v * s - my; ui(); redraw();
}
function bounds() {
  if (!S.cells.size) return null; let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
  for (const k of S.cells.keys()) { const [x, y] = k.split(',').map(Number); a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return { x0: a, y0: b, x1: c, y1: d };
}
function fit() {
  const b = bounds() || { x0: 0, y0: 0, x1: 0, y1: 0 };
  const w = b.x1 - b.x0 + 5, h = b.y1 - b.y0 + 5;
  S.zoom = clamp(Math.min(sc.clientWidth / w, sc.clientHeight / h) / BASE, 0.04, 0.5); sizeSpacer();
  centerCell((b.x0 + b.x1) / 2 - .5 + (S.mirror ? 1 : 0) * 0, (b.y0 + b.y1) / 2 - .5); ui(); redraw();
}
 
/* ---------- Dibujo ---------- */
let raf = 0;
function redraw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); drawMini(); }); }
function draw() {
  const w = cv.width = sc.clientWidth, h = cv.height = sc.clientHeight, s = cellPx(), sl = sc.scrollLeft, st = sc.scrollTop, o = R * s;
  const T = 40, ox = -(sl % T), oy = -(st % T), ix = Math.floor(sl / T), iy = Math.floor(st / T);
  for (let y = oy, j = 0; y < h; y += T, j++) for (let x = ox, i = 0; x < w; x += T, i++) { ctx.fillStyle = (i + j + ix + iy) % 2 ? '#dadada' : '#e4e4e4'; ctx.fillRect(x, y, T, T); }
  const rect = k => { const [cx, cy] = k.split(',').map(Number); return [o + ux(cx) * s - sl, o + cy * s - st]; };
  ctx.setLineDash([6, 4]); ctx.strokeStyle = '#8a8a8a'; ctx.lineWidth = 1.5;
  for (const k of S.enabled) { if (S.cells.has(k)) continue; const [x, y] = rect(k); if (x > w || y > h || x < -s || y < -s) continue; ctx.strokeRect(x + .75, y + .75, s - 1.5, s - 1.5); }
  ctx.setLineDash([]); ctx.strokeStyle = '#0b1e2d'; ctx.lineWidth = Math.max(1, Math.min(2.5, s / 16));
  for (const [k, c] of S.cells) { const [x, y] = rect(k); if (x > w || y > h || x < -s || y < -s) continue; ctx.fillStyle = c; ctx.fillRect(x, y, s, s); ctx.strokeRect(x, y, s, s); }
}
function drawMini() {
  const m = $('mm'), g = m.getContext('2d'), W = m.width; g.clearRect(0, 0, W, W);
  const b = bounds() || { x0: 0, y0: 0, x1: 0, y1: 0 }, s = cellPx();
  const us = [ux(b.x0), ux(b.x1)], u0 = Math.min(...us), u1 = Math.max(...us) + 1;
  const vu0 = (sc.scrollLeft - R * s) / s, vu1 = (sc.scrollLeft + sc.clientWidth - R * s) / s, vv0 = (sc.scrollTop - R * s) / s, vv1 = (sc.scrollTop + sc.clientHeight - R * s) / s;
  const L = Math.min(u0, vu0), Rt = Math.max(u1, vu1), Tt = Math.min(b.y0, vv0), Bt = Math.max(b.y1 + 1, vv1), span = Math.max(Rt - L, Bt - Tt) + 2, k = W / span;
  const X = u => (u - L + (span - (Rt - L)) / 2) * k, Y = v => (v - Tt + (span - (Bt - Tt)) / 2) * k;
  for (const [key, c] of S.cells) { const [x, y] = key.split(',').map(Number); g.fillStyle = c; g.fillRect(X(ux(x)), Y(y), Math.max(1, k), Math.max(1, k)); }
  g.strokeStyle = '#e8506a'; g.lineWidth = 1.5; g.strokeRect(X(vu0), Y(vv0), (vu1 - vu0) * k, (vv1 - vv0) * k);
  m._inv = (px, py) => [px / k + L - (span - (Rt - L)) / 2, py / k + Tt - (span - (Bt - Tt)) / 2];
}
$('mm').addEventListener('mousedown', e => { const m = $('mm'), r = m.getBoundingClientRect(); if (!m._inv) return; const [u, v] = m._inv((e.clientX - r.left) * m.width / r.width, (e.clientY - r.top) * m.height / r.height); centerU(u, v); });
 
/* ---------- Edición ---------- */
let stroke = null, lastKey = null, pan = null;
function cellAt(e) {
  const r = sc.getBoundingClientRect(), s = cellPx();
  const u = (sc.scrollLeft + e.clientX - r.left - R * s) / s, v = (sc.scrollTop + e.clientY - r.top - R * s) / s;
  return [colOf(u), Math.floor(v)];
}
function mark() { if (!stroke.changed) { S.undo.push(stroke.before); S.redo = []; stroke.changed = true; } changed(); }
function apply(e, first) {
  const [cx, cy] = cellAt(e), k = K(cx, cy); if (k === lastKey) return; lastKey = k;
  if (stroke.btn === 2 || S.tool === 'erase') { if (S.cells.delete(k)) mark(); return; }
  if (S.tool === 'bucket' && S.cells.has(k)) { if (first) bucket(k); return; }
  if (!S.enabled.has(k) && !S.cells.has(k)) return;
  if (S.cells.get(k) === S.color) return;
  S.cells.set(k, S.color); mark();
}
function bucket(k) {
  const from = S.cells.get(k); if (from === S.color) return;
  const q = [k], seen = new Set([k]);
  while (q.length) { const c = q.pop(); S.cells.set(c, S.color); const [x, y] = c.split(',').map(Number);
    for (const [dx, dy] of DIRS) { const n = K(x + dx, y + dy); if (!seen.has(n) && S.cells.get(n) === from) { seen.add(n); q.push(n); } } }
  mark();
}
sc.addEventListener('mousedown', e => {
  const r = sc.getBoundingClientRect(); if (e.clientX - r.left > sc.clientWidth || e.clientY - r.top > sc.clientHeight) return;
  e.preventDefault();
  if (e.button === 1) { pan = { x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop }; return; }
  if (e.button > 2) return;
  stroke = { btn: e.button, before: snap(), changed: false }; lastKey = null; apply(e, true);
});
window.addEventListener('mousemove', e => {
  if (pan) { sc.scrollLeft = pan.l - (e.clientX - pan.x); sc.scrollTop = pan.t - (e.clientY - pan.y); return; }
  if (stroke) apply(e, false);
});
window.addEventListener('mouseup', () => { stroke = null; pan = null; });
sc.addEventListener('contextmenu', e => e.preventDefault());
sc.addEventListener('wheel', e => { e.preventDefault(); const r = sc.getBoundingClientRect(); setZoom(S.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
sc.addEventListener('scroll', redraw); window.addEventListener('resize', redraw);
 
function undo() { if (!S.undo.length) return; S.redo.push(snap()); restore(S.undo.pop()); changed(); }
function redo() { if (!S.redo.length) return; S.undo.push(snap()); restore(S.redo.pop()); changed(); }
 
/* ---------- Análisis ---------- */
function analyze() {
  const per = new Map();
  for (const [k, c] of S.cells) {
    const [x, y] = k.split(',').map(Number), o = per.get(c) || { hex: c, cuadros: 0, bordes: 0 }; o.cuadros++;
    for (const [dx, dy] of DIRS) if (!S.cells.has(K(x + dx, y + dy))) o.bordes++;   // lado descubierto = +1 papelito (del color de esta celda)
    per.set(c, o);
  }
  const fin = o => { o.pc = o.cuadros * 8; o.total = o.pc + o.bordes; o.h2 = Math.ceil(o.total / 84); o.h3 = Math.ceil(o.total / 36); return o; };
  const g = { cuadros: 0, bordes: 0 };
  const colors = [...per.values()].map(o => { g.cuadros += o.cuadros; g.bordes += o.bordes; return fin(o); });
  fin(g);
  for (const c of colors) { const h = S.hojas.find(x => x.hex.toLowerCase() === c.hex.toLowerCase()); c.label = h ? h.name : 'Sin hoja asignada (' + c.hex + ')'; }
  const price = n => ({ gasto: n * 4, venta: n * 15 });
  // REGLA VENTA: se siguió la fórmula escrita (hojas * 15) y no el $10 de la imagen de ejemplo.
  // Si se decide que debe ser $10, cambiar 15 por 10 en la línea de arriba (una sola línea).
  g.p2 = price(g.h2); g.p3 = price(g.h3);
  return { g, colors };
}
function colHtml(n, a) {
  const { g, colors } = a, h = g['h' + n], p = g['p' + n];
  return `<div class="col"><h4>${n}x${n} cm</h4>
  <div class="blk"><div class="ln"><span>${g.cuadros} cuadros</span><u></u><b>${g.pc}</b></div><div class="ln"><span>Esquinas</span><u></u><b>${g.bordes}</b></div><div class="sep"></div>
  <div class="ln"><span>Papelitos:</span><u></u><b>${g.total}</b></div><div class="ln"><span>Hojas:</span><u></u><b>${h}</b></div></div>
  <div class="blk"><h5>Hojas:</h5>${colors.length ? colors.map(c => `<div class="ln"><i style="background:${c.hex}"></i><span>${esc(c.label)}</span><u></u><b>${c['h' + n]}</b></div>`).join('') : '<span class="muted">Sin cuadros</span>'}</div>
  <div class="blk"><h5>Precios:</h5><div class="ln"><span>Gasto</span><u></u><b>$${p.gasto}</b></div><div class="ln"><span>Venta</span><u></u><b>$${p.venta}</b></div></div></div>`;
}
function renderAn() { if ($('an').hidden) return; const a = analyze(); $('an').innerHTML = colHtml(2, a) + colHtml(3, a); }
 
/* ---------- Color ---------- */
function hsv2hex(h, s, v) { const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join(''); }
function hex2hsv(hex) { const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255, M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m; let h = 0;
  if (d) h = M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: h * 60, s: M ? d / M : 0, v: M }; }
function setColor(hex, keepHsv) { S.color = hex.toLowerCase(); if (!keepHsv) Object.assign(S, (({ h, s, v }) => ({ h, s, v }))(hex2hsv(S.color))); ui(); }
function drawWheel() {
  const a = (S.h - 90) * Math.PI / 180, hh = $('hh'), sh = $('sh');
  hh.style.left = 70 + 62 * Math.cos(a) + 'px'; hh.style.top = 70 + 62 * Math.sin(a) + 'px';
  sh.style.left = 32 + S.s * 76 + 'px'; sh.style.top = 32 + (1 - S.v) * 76 + 'px';
  $('sv').style.background = `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${S.h},100%,50%))`;
}
function dragOn(el, fn) { el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); fn(e); const mv = ev => fn(ev), up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); }); }
dragOn($('wheel'), e => {
  const r = $('wheel').getBoundingClientRect(), dx = e.clientX - r.left - 70, dy = e.clientY - r.top - 70;
  if ($('wheel')._m === undefined || e.type === 'pointerdown') $('wheel')._m = (Math.abs(dx) < 38 && Math.abs(dy) < 38) ? 'sv' : 'ring';
  if ($('wheel')._m === 'ring') S.h = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
  else { S.s = clamp((dx + 38) / 76, 0, 1); S.v = 1 - clamp((dy + 38) / 76, 0, 1); }
  setColor(hsv2hex(S.h, S.s, S.v), true);
});
 
/* ---------- Interfaz ---------- */
function ui() {
  $('title').innerHTML = 'CUBI ART ' + (S.name ? '' : '(No guardado) ') + esc((S.name || 'NuevoLienzo') + '.cub') + (S.dirty ? ' (*)' : '');
  $('prices').innerHTML = S.prices ? `<span>2x2: $${S.prices.p2}</span><span>3x3: $${S.prices.p3}</span>` : '';
  const z = (S.zoom * 100); $('zin').value = z.toFixed(2) + '%'; $('zl').textContent = z.toFixed(1) + '%';
  $('swatch').style.background = S.color; if (document.activeElement !== $('hex')) $('hex').value = S.color;
  $('undo').disabled = !S.undo.length; $('redo').disabled = !S.redo.length;
  $('pal').innerHTML = S.hojas.map((p, i) => `<button class="sw ${p.hex === S.color ? 'sel' : ''}" data-i="${i}" style="background:${p.hex}" title="${esc(p.name)}"></button>`).join('');
  document.querySelectorAll('#tools button').forEach(b => b.classList.toggle('on', b.dataset.t === S.tool));
  $('hEdit').classList.toggle('on', S.editHojas);
  $('hlist').innerHTML = S.hojas.map((h, i) => `<div class="hrow"><i style="background:${h.hex}"></i><span title="${esc(h.hex)}">${esc(h.name)}</span>${S.editHojas ? `<button data-e="${i}" title="Editar">✏️</button><button data-d="${i}" title="Borrar">🗑️</button>` : ''}</div>`).join('') || '<span class="muted">Sin hojas</span>';
  const m = $('mode'); m.textContent = S.mirror ? 'Inv.' : 'Normal'; m.classList.toggle('inv', S.mirror);
  drawWheel(); renderAn();
}
$('pal').onclick = e => { const b = e.target.closest('.sw'); if (b) setColor(S.hojas[b.dataset.i].hex); };
$('hex').oninput = e => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) setColor(e.target.value); };
$('hex').onblur = ui;
document.querySelectorAll('#tools button').forEach(b => b.onclick = () => { S.tool = b.dataset.t; ui(); });
$('hlist').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.e != null) hojaForm(+b.dataset.e); if (b.dataset.d != null) { if (confirm('¿Borrar la hoja "' + S.hojas[b.dataset.d].name + '"?')) { S.hojas.splice(b.dataset.d, 1); hojasChanged(); } } };
$('hEdit').onclick = () => { S.editHojas = !S.editHojas; ui(); };
$('hAdd').onclick = () => hojaForm(-1);
$('btnAn').onclick = () => { $('an').hidden = !$('an').hidden; $('btnAn').classList.toggle('on', !$('an').hidden); renderAn(); };
$('undo').onclick = undo; $('redo').onclick = redo;
for (const [a, b] of [['zm', -1], ['zp', 1], ['zm2', -1], ['zp2', 1]]) $(a).onclick = () => setZoom(S.zoom * (b > 0 ? 1.25 : 0.8));
$('zf').onclick = $('zf2').onclick = fit;
$('zin').onchange = e => { const v = parseFloat(e.target.value); if (v > 0) setZoom(v / 100); else ui(); };
$('mode').onclick = () => { const s = cellPx(), u = (sc.scrollLeft + sc.clientWidth / 2 - R * s) / s, v = (sc.scrollTop + sc.clientHeight / 2 - R * s) / s; S.mirror = !S.mirror; centerU(-u, v); ui(); redraw(); };
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  if (e.key === 'Escape') closeM();
});
 
/* ---------- Menús ---------- */
document.querySelectorAll('.mbtn').forEach(b => b.onclick = e => { e.stopPropagation(); const m = b.parentElement, o = m.classList.contains('open'); document.querySelectorAll('.menu').forEach(x => x.classList.remove('open')); if (!o) m.classList.add('open'); });
document.addEventListener('click', () => document.querySelectorAll('.menu').forEach(x => x.classList.remove('open')));
const ACT = { new: nuevo, close: nuevo, open: openModal, save: guardar, saveas: saveAsModal, png: () => exportImg('png'), jpg: () => exportImg('jpg'), cub: () => download(S.name || 'NuevoLienzo', toCub()), undo, redo,
  exit: () => { if (!S.dirty || confirm('Hay cambios sin guardar. ¿Salir de todos modos?')) { window.close(); document.body.innerHTML = '<p style="padding:30px">Puedes cerrar esta pestaña.</p>'; } } };
document.querySelectorAll('.drop button[data-a]').forEach(b => b.onclick = () => ACT[b.dataset.a]());
 
/* ---------- Modales ---------- */
const M = $('modal');
function modal(html, cls = '') { M.innerHTML = `<div class="box ${cls}"><button class="x" id="mx" aria-label="Cerrar">✕</button>${html}</div>`; M.hidden = false; $('mx').onclick = closeM; }
function closeM() { M.hidden = true; M.innerHTML = ''; }
M.addEventListener('mousedown', e => { if (e.target === M) closeM(); });
 
$('palAll').onclick = palModal;
function palModal() {
  modal(`<div class="pgrid">${S.hojas.map((p, i) => `<button class="sw" data-i="${i}" style="background:${p.hex}" title="${esc(p.name)}" draggable="true"></button>`).join('')}</div><p class="hint">Arrastra un color para cambiar su orden.</p><button class="plus" id="pplus" title="Agregar hoja">+</button>`);
  const grid = M.querySelector('.pgrid'); let from = null;
  grid.ondragstart = e => { const b = e.target.closest('.sw'); if (!b) return; from = +b.dataset.i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(from)); b.style.opacity = .4; };
  grid.ondragend = e => { const b = e.target.closest('.sw'); if (b) b.style.opacity = ''; };
  grid.ondragover = e => { if (from !== null && e.target.closest('.sw')) e.preventDefault(); };
  grid.ondrop = e => {
    const b = e.target.closest('.sw'); if (!b || from === null) return; e.preventDefault();
    const to = +b.dataset.i; if (to !== from) { const [m] = S.hojas.splice(from, 1); S.hojas.splice(to, 0, m); hojasChanged(); palModal(); }   // paleta y hojas son la misma lista
    from = null;
  };
  M.querySelector('.pgrid').onclick = e => { const b = e.target.closest('.sw'); if (b) { setColor(S.hojas[b.dataset.i].hex); closeM(); } };
  $('pplus').onclick = () => hojaForm(-1);   // paleta y hojas son la misma lista
}
function hojaForm(i) {
  const h = S.hojas[i] || { name: '', hex: S.color };
  modal(`<h3 style="margin:0 0 12px">${i < 0 ? 'Agregar hoja' : 'Editar hoja'}</h3><div class="crow"><input type="color" id="hc" value="${h.hex}"><input class="fld" id="hn" placeholder="Nombre" value="${esc(h.name)}" style="margin:0"></div><div class="err" id="er"></div><div class="acts"><button class="pri" id="ok">Guardar</button><button id="no">Cancelar</button></div>`, 'narrow');
  $('no').onclick = closeM;
  $('ok').onclick = () => { const name = $('hn').value.trim(); if (!name) { $('er').textContent = 'Escribe un nombre para la hoja.'; return; }
    const o = { name, hex: $('hc').value.toLowerCase() }; if (i < 0) S.hojas.push(o); else S.hojas[i] = o; hojasChanged(); closeM(); };
}
async function openModal() {
  let list; try { list = await listDrawings(); } catch (e) { return fail(e); }
  modal(`<div class="gal">${list.map(d => `<button data-id="${d.id}">${d.thumb ? `<img src="${d.thumb}" alt="">` : '<div class="noimg"></div>'}${esc(d.name)}</button>`).join('') || '<p style="grid-column:1/-1">Aún no hay dibujos guardados.</p>'}</div><div class="acts"><button id="of">Abrir archivo .cub…</button></div>`);
  M.querySelector('.gal').onclick = async e => { const b = e.target.closest('button'); if (!b) return; if (S.dirty && !confirm('Hay cambios sin guardar. ¿Abrir de todos modos?')) return; let d; try { d = await loadDrawing(b.dataset.id); } catch (er) { return fail(er); } if (d) { fromCub(d, b.dataset.id); closeM(); } };
  $('of').onclick = () => $('file').click();
}
$('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { fromCub(JSON.parse(await f.text()), null, f.name.replace(/\.cub$/i, '')); closeM(); } catch { alert('No se pudo leer el archivo .cub.'); } };
function saveAsModal() {
  const sug = analyze().g, d2 = S.prices ? S.prices.p2 : sug.p2.venta, d3 = S.prices ? S.prices.p3 : sug.p3.venta;   // por defecto: precio de venta sugerido
  modal(`<input class="fld" id="sn" placeholder="Nombre" value="${esc(S.name || '')}"><div style="font:12px var(--mono);margin-bottom:6px">Precios *</div><div class="two"><label>2x2 cm<input class="fld" id="s2" inputmode="decimal" placeholder="10.00" value="${d2}"></label><label>3x3 cm<input class="fld" id="s3" inputmode="decimal" placeholder="10.00" value="${d3}"></label></div><div class="err" id="er"></div><div class="acts"><button class="pri" id="ok">Guardar</button><button id="no">Cancelar</button></div>`, 'narrow');
  $('no').onclick = closeM;
  $('ok').onclick = async () => {
    const name = $('sn').value.trim().replace(/\.cub$/i, ''), p2 = parseFloat($('s2').value), p3 = parseFloat($('s3').value);
    if (!name) return void ($('er').textContent = 'Escribe un nombre.');
    if (!(p2 >= 0) || !(p3 >= 0)) return void ($('er').textContent = 'Escribe los precios de 2x2 y 3x3 (números).');
    S.name = name; S.prices = { p2, p3 }; closeM(); await doSave();
  };
}
 
/* ---------- Archivo .cub ---------- */
function toCub() {
  const b = bounds();
  return { version: 1, name: S.name, prices: S.prices, canvas: { width: b ? b.x1 - b.x0 + 1 : 0, height: b ? b.y1 - b.y0 + 1 : 0 },
    cells: [...S.cells].map(([k, color]) => { const [x, y] = k.split(',').map(Number); return { x, y, color }; }) };   // el .cub guarda SOLO el dibujo; las hojas viven aparte (inventario del usuario)
}
function fromCub(d, id = null, fallbackName = null) {
  if (!d || d.version !== 1 || !Array.isArray(d.cells)) { alert('Archivo .cub no válido (versión no compatible).'); return; }
  S.cells = new Map(d.cells.filter(c => /^#[0-9a-f]{6}$/i.test(c.color)).map(c => [K(c.x | 0, c.y | 0), c.color.toLowerCase()]));
  S.name = d.name || fallbackName; S.prices = d.prices || null; S.id = id; S.undo = []; S.redo = []; S.dirty = false;
  recalc(); ui(); fit();
}
function download(name, data) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = name + '.cub'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
function render(px, bg) {
  const b = bounds(); if (!b) return null; const c = document.createElement('canvas'), w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1; c.width = w * px; c.height = h * px; const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.strokeStyle = '#0b1e2d'; g.lineWidth = Math.max(1, px / 16);
  for (const [k, col] of S.cells) { const [x, y] = k.split(',').map(Number), X = (S.mirror ? b.x1 - x : x - b.x0) * px, Y = (y - b.y0) * px; g.fillStyle = col; g.fillRect(X, Y, px, px); g.strokeRect(X, Y, px, px); }
  return c;
}
function exportImg(t) {
  const c = render(40, t === 'jpg' ? '#ffffff' : null); if (!c) return alert('Dibuja algo antes de exportar.');
  c.toBlob(bl => { const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = (S.name || 'NuevoLienzo') + '.' + t; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }, t === 'jpg' ? 'image/jpeg' : 'image/png', .92);
}
async function doSave() {
  const data = toCub(), c = render(Math.max(4, Math.floor(160 / Math.max(data.canvas.width, data.canvas.height, 1))), '#ffffff');
  try { S.id = await saveDrawing(S.name, data, c ? c.toDataURL('image/png') : null); } catch (e) { return fail(e); }
  download(S.name, data); S.dirty = false; ui();
}
function guardar() { if (!S.name || !S.prices) saveAsModal(); else doSave(); }
function nuevo() {
  if (S.dirty && !confirm('Hay cambios sin guardar. ¿Continuar?')) return;
  Object.assign(S, { cells: new Map(), name: null, id: null, prices: null, dirty: false, undo: [], redo: [] });
  recalc(); ui(); setZoom(0.1666); centerCell(0, 0); redraw();
}
 
/* ---------- Inicio ---------- */
{ const lh = localHojas(); if (lh) S.hojas = lh; }
recalc(); sizeSpacer(); centerCell(0, 0); setColor('#ffffff'); ui(); redraw();
requestAnimationFrame(() => { centerCell(0, 0); redraw(); });
 