'use strict';
/* ============ CUBI ART · Editor ============ */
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
  capas: [new Map()], capa: 0, ver3d: false, rol: null,
  tarifa: { costo: null, venta: null },                      // $ por hoja; viene de la tabla `ajustes` (el costo solo lo recibe el admin)
  get cells() { return this.capas[this.capa]; },             // cuadros de la capa activa
  enabled: new Set(), color: '#ffffff', tool: 'paint', zoom: 0.1666, mirror: false,
  lienzo: {},                       // identidad del lienzo abierto: cambia al abrir otro o crear uno nuevo
  name: null, id: null, prices: null, dirty: false, undo: [], redo: [],
  hojas: DEF_HOJAS.map(([name, hex]) => ({ name, hex })),
  h: 0, s: 0, v: 1
};
 
/* ---------- Geometría y estado ---------- */
const sc = $('scroller'), cv = $('cv'), ctx = cv.getContext('2d'), sp = $('spacer');
const cellPx = () => BASE * S.zoom;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ux = cx => S.mirror ? -(cx + 1) : cx;           // coordenada horizontal en unidades de celda (con espejo)
const colOf = u => S.mirror ? Math.floor(-u) : Math.floor(u);
 
function recalc() {
  S.enabled = new Set([K(0, 0)]);                      // celda inicial siempre habilitada
  for (const k of S.cells.keys()) { const [x, y] = k.split(',').map(Number); for (const [dx, dy] of DIRS) S.enabled.add(K(x + dx, y + dy)); }
  for (const m of [S.capas[S.capa - 1], S.capas[S.capa + 1]]) if (m) for (const k of m.keys()) S.enabled.add(k);   // también se une a la capa vecina
}
const snap = () => ({ capa: S.capa, capas: S.capas.map(m => [...m]) });
function restore(a) { S.capas = a.capas.map(m => new Map(m)); S.capa = a.capa; recalc(); }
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
  if (!S.capas.some(m => m.size)) return null; let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
  for (const m of S.capas) for (const k of m.keys()) { const [x, y] = k.split(',').map(Number); a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return { x0: a, y0: b, x1: c, y1: d };
}
function fit() {
  const b = bounds() || { x0: 0, y0: 0, x1: 0, y1: 0 };
  const w = b.x1 - b.x0 + 5, h = b.y1 - b.y0 + 5;
  S.zoom = clamp(Math.min(sc.clientWidth / w, sc.clientHeight / h) / BASE, 0.04, 0.5); sizeSpacer();
  centerCell((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2); ui(); redraw();
}
 
/* ---------- Dibujo ---------- */
let raf = 0;
function redraw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (S.ver3d) draw3d(); else draw(); drawMini(); }); }
function draw() {
  const w = cv.width = sc.clientWidth, h = cv.height = sc.clientHeight, s = cellPx(), sl = sc.scrollLeft, st = sc.scrollTop, o = R * s;
  const T = 40, ox = -(sl % T), oy = -(st % T), ix = Math.floor(sl / T), iy = Math.floor(st / T);
  for (let y = oy, j = 0; y < h; y += T, j++) for (let x = ox, i = 0; x < w; x += T, i++) { ctx.fillStyle = (i + j + ix + iy) % 2 ? '#dadada' : '#e4e4e4'; ctx.fillRect(x, y, T, T); }
  const rect = k => { const [cx, cy] = k.split(',').map(Number); return [o + ux(cx) * s - sl, o + cy * s - st]; };
  const guia = S.capas[S.capa - 1] || S.capas[S.capa + 1];        // capa vecina en transparente, como referencia
  if (guia) { ctx.globalAlpha = .35; ctx.strokeStyle = '#0b1e2d'; ctx.lineWidth = 1; for (const [k, c] of guia) { const [x, y] = rect(k); if (x > w || y > h || x < -s || y < -s) continue; ctx.fillStyle = c; ctx.fillRect(x, y, s, s); ctx.strokeRect(x, y, s, s); } ctx.globalAlpha = 1; }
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
  if (S.tool === 'pick') { if (first && S.cells.has(k)) setColor(S.cells.get(k)); return; }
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
  document.activeElement.blur();                       // confirma lo que se esté escribiendo (nombre, precio, zoom)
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
// REGLA: 6 papelitos por cubo y +1 por cada una de sus 6 caras sin vecino (cuentan las capas de atrás y de adelante).
// Con una sola capa da lo mismo que la regla original: 8 por cuadro (6 + frente + atrás) y +1 por lado descubierto.
function analyze(capas = S.capas) {
  const per = new Map();
  capas.forEach((cells, z) => { for (const [k, c] of cells) {
    const [x, y] = k.split(',').map(Number), o = per.get(c) || { hex: c, cuadros: 0, bordes: 0 }; o.cuadros++;
    for (const [dx, dy] of DIRS) if (!cells.has(K(x + dx, y + dy))) o.bordes++;   // lado descubierto = +1 papelito (del color de esta celda)
    for (const v of [capas[z - 1], capas[z + 1]]) if (!v || !v.has(k)) o.bordes++;
    per.set(c, o);
  } });
  const fin = o => { o.pc = o.cuadros * 6; o.total = o.pc + o.bordes; o.h2 = Math.ceil(o.total / 84); o.h3 = Math.ceil(o.total / 36); return o; };
  const g = { cuadros: 0, bordes: 0 };
  const colors = [...per.values()].map(o => { g.cuadros += o.cuadros; g.bordes += o.bordes; return fin(o); });
  fin(g);
  for (const c of colors) { const h = S.hojas.find(x => x.hex.toLowerCase() === c.hex.toLowerCase()); c.hoja = h; c.label = h ? h.name : 'Sin hoja asignada (' + c.hex + ')'; }
  const t = S.tarifa, por = (n, v) => v == null ? null : Math.round(n * v * 100) / 100;
  const price = n => ({ gasto: por(n, t.costo), venta: por(n, t.venta) });
  // REGLA PRECIOS: hojas × costo por hoja (gasto) y hojas × venta por hoja; ambos se configuran en Ajustes del negocio.
  g.p2 = price(g.h2); g.p3 = price(g.h3);
  return { g, colors };
}
const pesos = v => v == null ? '$ –' : '$' + v;
function colHtml(n, a) {
  const { g, colors } = a, h = g['h' + n], p = g['p' + n], b = caja(), cm = i => (b ? (b[1][i] - b[0][i]) * n : 0) + ' cm';   // cada cubo mide n cm por lado
  return `<div class="col"><h4>${n}x${n} cm</h4>
  <div class="blk"><h5>Dimensiones:</h5>${['Ancho', 'Largo', 'Profundidad'].map((t, i) => `<div class="ln"><span>${t}</span><u></u><b>${cm(i)}</b></div>`).join('')}</div>
  ${S.rol !== 'admin' ? `<div class="blk"><h5>Precio:</h5><div class="ln"><span>Venta</span><u></u><b>${pesos(p.venta)}</b></div></div></div>` : `<div class="blk"><div class="ln"><span>${g.cuadros} cubos</span><u></u><b>${g.pc}</b></div><div class="ln"><span>Caras libres</span><u></u><b>${g.bordes}</b></div><div class="sep"></div>
  <div class="ln"><span>Papelitos:</span><u></u><b>${g.total}</b></div><div class="ln"><span>Hojas:</span><u></u><b>${h}</b></div></div>
  <div class="blk"><h5>Hojas:</h5>${colors.length ? colors.map(c => `<div class="ln"><i style="background:${c.hex}"></i><span>${esc(c.label)}</span><u></u><b>${c['h' + n]}</b></div>`).join('') : '<span class="muted">Sin cuadros</span>'}</div>
  <div class="blk"><h5>Precios:</h5><div class="ln"><span>Gasto</span><u></u><b>${pesos(p.gasto)}</b></div><div class="ln"><span>Venta</span><u></u><b>${pesos(p.venta)}</b></div></div></div>`}`;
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
  $('nog').hidden = !!S.id; $('fname').textContent = (S.name || 'NuevoLienzo') + '.cub'; $('mod').hidden = !S.dirty;
  document.querySelectorAll('.solo-admin').forEach(e => { e.hidden = S.rol !== 'admin'; }); $('ses').textContent = S.rol ? 'Cerrar sesión' : 'Iniciar sesión'; $('logo').disabled = S.rol !== 'admin';
  for (const p of ['p2', 'p3']) $(p).textContent = S.prices && S.prices[p] != null ? '$' + S.prices[p] : '$ –';
  capasUI(); const z = (S.ver3d ? cam.zoom : S.zoom) * 100; $('zin').value = z.toFixed(2) + '%';
  $('swatch').style.background = S.color; if (document.activeElement !== $('hex')) $('hex').value = S.color;
  $('undo').disabled = !S.undo.length; $('redo').disabled = !S.redo.length;
  $('pal').innerHTML = S.hojas.map((p, i) => `<button class="sw ${p.hex === S.color ? 'sel' : ''}" data-i="${i}" style="background:${p.hex}" title="${esc(p.name)}"></button>`).join('');
  document.querySelectorAll('#tools button').forEach(b => b.classList.toggle('on', b.dataset.t === S.tool));
  $('hlist').innerHTML = S.hojas.map(h => `<div class="hrow"><i style="background:${h.hex}"></i><span title="${esc(h.hex)}">${esc(h.name)}</span>${stock(h.cantidad)}</div>`).join('') || '<span class="muted">Sin hojas</span>';
  const m = $('mode'); m.textContent = S.mirror ? 'Inv.' : 'Normal'; m.classList.toggle('inv', S.mirror);
  drawWheel(); renderAn();
}
$('pal').onclick = e => { const b = e.target.closest('.sw'); if (b) setColor(S.hojas[b.dataset.i].hex); };
$('hex').oninput = e => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) setColor(e.target.value); };
$('hex').onblur = ui;
document.querySelectorAll('#tools button').forEach(b => b.onclick = () => { S.tool = b.dataset.t; ui(); });
$('btnAn').onclick = () => { $('an').hidden = !$('an').hidden; $('btnAn').classList.toggle('on', !$('an').hidden); renderAn(); };
$('undo').onclick = undo; $('redo').onclick = redo;
const zoomPor = f => S.ver3d ? zoom3d(cam.zoom * f) : setZoom(S.zoom * f);
$('zm').onclick = () => zoomPor(0.8); $('zp').onclick = () => zoomPor(1.25); $('zf').onclick = () => { if (S.ver3d) { Object.assign(cam, CAM0); zoom3d(1); } else fit(); };
$('zin').onchange = e => { const v = parseFloat(e.target.value); if (v > 0) (S.ver3d ? zoom3d : setZoom)(v / 100); else ui(); };
$('mode').onclick = () => { const s = cellPx(), u = (sc.scrollLeft + sc.clientWidth / 2 - R * s) / s, v = (sc.scrollTop + sc.clientHeight / 2 - R * s) / s; S.mirror = !S.mirror; centerU(-u, v); ui(); redraw(); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeM();
  if (e.target.tagName === 'INPUT' || !M.hidden) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
});
 
/* ---------- Menús ---------- */
document.querySelectorAll('.mbtn').forEach(b => b.onclick = e => { e.stopPropagation(); const m = b.parentElement, o = m.classList.contains('open'); document.querySelectorAll('.menu').forEach(x => x.classList.remove('open')); if (!o) m.classList.add('open'); });
document.addEventListener('click', () => document.querySelectorAll('.menu').forEach(x => x.classList.remove('open')));
// Pide sesión y espera a saber el rol antes de seguir.
const conRol = fn => async () => { try { await currentUser(); if (!S.rol) await pullSesion(); } catch (e) { return fail(e); } return fn(); };
const ACT = { new: nuevo, open: openModal, save: conRol(guardar), saveas: conRol(guardarComo), ses: () => S.rol ? cerrarSesion() : conRol(() => {})(), png: () => exportImg('png'), jpg: () => exportImg('jpg'), cub: () => download(S.name || 'NuevoLienzo', toCub()), undo, redo,
  exit: () => { if (!S.dirty || confirm('Hay cambios sin guardar. ¿Salir de todos modos?')) { window.close(); document.body.innerHTML = '<p style="padding:30px">Puedes cerrar esta pestaña.</p>'; } } };
document.querySelectorAll('.drop button[data-a]').forEach(b => b.onclick = () => ACT[b.dataset.a]());
 
/* ---------- Modales ---------- */
const M = $('modal');
function modal(html, cls = '') { M.innerHTML = `<div class="box ${cls}"><button class="x" id="mx" aria-label="Cerrar">✕</button>${html}</div>`; M.hidden = false; $('mx').onclick = closeM; }
function closeM() { M.hidden = true; M.innerHTML = ''; }
M.addEventListener('mousedown', e => { if (e.target === M) closeM(); });
 
async function openModal() {
  let list; try { list = await listDrawings(); } catch (e) { return fail(e); }
  modal(`<div class="gal">${list.map(d => `<div data-id="${d.id}"><button data-a="abrir">${d.thumb ? `<img src="${d.thumb}" alt="">` : '<div class="noimg"></div>'}${esc(d.name)}</button><div class="gacts">${S.rol === 'admin' ? `<label class="pub" title="Mostrar en el catálogo de la página web"><input type="checkbox" data-a="publicar" ${d.publicado ? 'checked' : ''}> En la página</label><button class="small" data-a="desc">Descripción</button> <button class="small" data-a="foto" title="Foto real de la figura para la página">${d.foto ? 'Cambiar foto' : 'Foto'}</button>${d.foto ? ' <button class="small" data-a="sinfoto">Quitar foto</button>' : ''} <button class="small" data-a="ig" title="Enlace a la publicación de Instagram">${d.instagram ? 'Instagram ✓' : 'Instagram'}</button> ` : ''}<button class="small" data-a="borrar">Borrar</button></div></div>`).join('') || '<p style="grid-column:1/-1">Aún no hay dibujos guardados.</p>'}</div><div class="acts"><button id="of">Abrir archivo .cub…</button></div>`);
  M.querySelector('.gal').onchange = async e => {      // admin: mostrar u ocultar en el catálogo de la página
    const c = e.target; if (c.dataset.a !== 'publicar') return; const id = c.closest('[data-id]').dataset.id;
    c.disabled = true; try { await editarDibujo(id, { publicado: c.checked }); list.find(x => x.id === id).publicado = c.checked; } catch (er) { c.checked = !c.checked; fail(er); } finally { c.disabled = false; }
  };
  M.querySelector('.gal').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return; const id = b.closest('[data-id]').dataset.id, it = list.find(x => x.id === id);
    if (b.dataset.a === 'borrar') return borrarGuardado(id, it.name);
    if (b.dataset.a === 'desc') {
      const t = prompt(`Descripción de "${it.name}" para la página web (vacío = sin descripción):`, it.descripcion || ''); if (t === null) return;
      try { await editarDibujo(id, { descripcion: t.trim() || null }); it.descripcion = t.trim() || null; } catch (er) { fail(er); } return;
    }
    if (b.dataset.a === 'foto') {
      const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*';
      f.onchange = async () => { if (!f.files[0]) return; b.disabled = true; b.textContent = 'Subiendo…'; try { await subirFoto(id, f.files[0], it.foto); } catch (er) { fail(er); } await openModal(); };
      return f.click();
    }
    if (b.dataset.a === 'sinfoto') {
      if (!confirm(`¿Quitar la foto de "${it.name}"? En la página se verá el dibujo.`)) return;
      try { await quitarFoto(id, it.foto); } catch (er) { fail(er); } return openModal();
    }
    if (b.dataset.a === 'ig') {
      const t = prompt(`Enlace de la publicación de Instagram de "${it.name}" (vacío = sin enlace):`, it.instagram || ''); if (t === null) return;
      const url = t.trim(); if (url && !/^https:\/\/(www\.)?instagram\.com\/(p|reel)\/[\w-]+/.test(url)) return alert('Pega el enlace de una publicación, por ejemplo https://www.instagram.com/p/ABC123/');
      try { await editarDibujo(id, { instagram: url || null }); } catch (er) { fail(er); } return openModal();
    }
    if (S.dirty && !confirm('Hay cambios sin guardar. ¿Abrir de todos modos?')) return;
    let d; try { d = await loadDrawing(id); } catch (er) { return fail(er); }
    fromCub(d, id); closeM();
  };
  $('of').onclick = () => $('file').click();
}
$('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { fromCub(JSON.parse(await f.text()), null, f.name.replace(/\.cub$/i, '')); closeM(); } catch { alert('No se pudo leer el archivo .cub.'); } };
async function borrarGuardado(id, name) {
  if (!confirm(`¿Borrar el dibujo "${name}"? No se puede deshacer. Sus pedidos se conservan.`)) return;
  try { await borrarDibujo(id); } catch (e) { return fail(e); }
  if (S.id === id) { S.id = null; S.dirty = true; ui(); }   // sigue en el lienzo, pero ya sin registro: Guardar crearía uno nuevo
  await openModal();
}
// Pide nombre (y precios, solo al admin) y guarda en el registro `id` (null = registro nuevo).
function saveModal(titulo, id, nombre) {
  const sug = analyze().g, { p2: d2 = null, p3: d3 = null } = S.prices || {};
  modal(`<h3>${titulo}</h3><input class="fld" id="sn" placeholder="Nombre" value="${esc(nombre || '')}">${S.rol === 'admin' ? `<div class="lb">Precios *</div><div class="two"><label class="lb">2x2 cm<input class="fld" id="s2" inputmode="decimal" placeholder="10.00" value="${d2 ?? sug.p2.venta ?? ''}"></label><label class="lb">3x3 cm<input class="fld" id="s3" inputmode="decimal" placeholder="10.00" value="${d3 ?? sug.p3.venta ?? ''}"></label></div>` : ''}<div class="err" id="er"></div><div class="acts"><button class="pri" id="ok">Guardar</button><button id="no">Cancelar</button></div>`, 'narrow');
  $('no').onclick = closeM;
  $('ok').onclick = async () => {
    const name = $('sn').value.trim().replace(/\.cub$/i, ''), admin = !!$('s2'), p2 = admin && parseFloat($('s2').value), p3 = admin && parseFloat($('s3').value);
    if (!name) return void ($('er').textContent = 'Escribe un nombre.');
    if (admin && (!(p2 >= 0) || !(p3 >= 0))) return void ($('er').textContent = 'Escribe los precios de 2x2 y 3x3 (números).');
    const ok = $('ok'); ok.disabled = true;
    if (await doSave(id, name, admin ? { p2, p3 } : null)) closeM(); else ok.disabled = false;
  };
}

/* ---------- Archivo .cub ---------- */
// Versión 2: cada cuadro lleva su capa en `z` y `canvas.layers` dice cuántas hay. La versión 1 (sin capas) se abre como una sola.
function toCub(name = S.name, prices = S.rol === 'cliente' ? null : S.prices) {   // los precios los pone el negocio
  const b = bounds(), canvas = { width: b ? b.x1 - b.x0 + 1 : 0, height: b ? b.y1 - b.y0 + 1 : 0, layers: S.capas.length };
  return { version: 2, name, prices, canvas,
    cells: S.capas.flatMap((m, z) => [...m].map(([k, color]) => { const [x, y] = k.split(',').map(Number); return { x, y, z, color }; })) };   // el .cub guarda SOLO el dibujo; las hojas viven aparte (inventario del usuario)
}
function capasDe(d) {
  const n = clamp((d.canvas && d.canvas.layers) | 0, 1, MAX_CAPAS), capas = Array.from({ length: n }, () => new Map());
  for (const c of d.cells) { const m = capas[c.z | 0]; if (m && /^#[0-9a-f]{6}$/i.test(c.color)) m.set(K(c.x | 0, c.y | 0), c.color.toLowerCase()); }
  return capas;
}
function fromCub(d, id = null, fallbackName = null) {
  if (!d || (d.version !== 1 && d.version !== 2) || !Array.isArray(d.cells)) { alert('Archivo .cub no válido (versión no compatible).'); return; }
  Object.assign(S, { capas: capasDe(d), capa: 0, ver3d: false, lienzo: {} }); Object.assign(cam, CAM0);
  S.name = d.name || fallbackName; S.prices = d.prices || null; S.id = id; S.undo = []; S.redo = []; S.dirty = false;
  recalc(); ui(); fit();
}
function download(name, data) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = name + '.cub'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
// Con una capa la imagen sale de frente; con varias, o si se pasa una cámara, en 3D.
function render(px, bg, camara = S.capas.length > 1 ? CAM0 : null) {
  if (camara) return render3d(px, bg, camara);
  const b = bounds(); if (!b) return null; const c = document.createElement('canvas'), w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1; c.width = w * px; c.height = h * px; const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  g.strokeStyle = '#0b1e2d'; g.lineWidth = Math.max(1, px / 16);
  for (const [k, col] of S.cells) { const [x, y] = k.split(',').map(Number), X = (S.mirror ? b.x1 - x : x - b.x0) * px, Y = (y - b.y0) * px; g.fillStyle = col; g.fillRect(X, Y, px, px); g.strokeRect(X, Y, px, px); }
  return c;
}
function exportImg(t) {
  const c = render(40, t === 'jpg' ? '#ffffff' : null, S.ver3d || S.capas.length > 1 ? cam : null); if (!c) return alert('Dibuja algo antes de exportar.');
  c.toBlob(bl => { const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = (S.name || 'NuevoLienzo') + '.' + t; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }, t === 'jpg' ? 'image/jpeg' : 'image/png', .92);
}
let guardando = false, cola = Promise.resolve();
const enCola = fn => { const r = cola.then(fn); cola = r.catch(() => {}); return r; };   // una escritura de dibujos a la vez, en orden
async function doSave(id, name, prices) {           // S solo cambia si la base de datos confirma; devuelve si se guardó
  if (guardando) return false; guardando = true;
  const { lienzo, dirty: sucio, name: n0, prices: p0 } = S, data = toCub(name, prices), c = render(Math.max(4, Math.floor(160 / Math.max(data.canvas.width, data.canvas.height, data.canvas.layers))), '#ffffff');
  S.dirty = false;                                  // lo que se pinte mientras guarda vuelve a marcar cambios
  try {
    const nuevoId = await enCola(() => saveDrawing(id, name, data, c ? c.toDataURL('image/png') : null));
    if (S.lienzo === lienzo) Object.assign(S, { id: nuevoId, name: S.name === n0 ? name : S.name, prices: S.prices === p0 ? prices : S.prices });   // respeta lo editado mientras guardaba
    return true;
  } catch (e) { if (S.lienzo === lienzo) S.dirty = S.dirty || sucio; fail(e); return false; } finally { guardando = false; ui(); }
}
// Guardar: crea el registro la primera vez y después lo actualiza.
function guardar() {
  const admin = S.rol === 'admin', faltan = admin && (!S.prices || S.prices.p2 == null || S.prices.p3 == null);
  if (!S.name || faltan) saveModal('Guardar', S.id, S.name); else doSave(S.id, S.name, admin ? S.prices : null);
}
// Guardar como: siempre crea otro registro; el original queda como estaba.
function guardarComo() { saveModal('Guardar como', null, S.id ? S.name + ' (copia)' : S.name); }

/* ---------- Nombre y precios editables en el encabezado ---------- */
// En un dibujo guardado se guarda al momento, sin incluir los cuadros pendientes; si aún no se guarda, queda para Guardar.
async function cambiarDatos(cambio) {
  Object.assign(S, cambio); const { id, name, prices, lienzo } = S;
  if (!id) { S.dirty = true; return ui(); }
  ui();
  try { await enCola(async () => { await currentUser(); const d = await loadDrawing(id); await editarDibujo(id, { name, data: { ...d, name, prices: S.rol === 'cliente' ? null : prices } }); }); }
  catch (e) { if (S.lienzo === lienzo) { S.dirty = true; ui(); } fail(e); }      // el cambio sigue en pantalla: Guardar lo reintenta
}
// Al hacer clic, el botón se vuelve un campo. Enter o salir confirma; Escape cancela. `leer` devuelve null si el texto no es válido.
function editable(b, valor, leer, error, aplicar) {
  b.onclick = () => {
    const i = document.createElement('input'); i.className = 'edin'; i.value = valor(); i.setAttribute('aria-label', b.title); i.size = Math.max(6, i.value.length + 2);
    b.hidden = true; b.after(i); i.focus(); i.select(); let fin = false;
    const cerrar = v => { if (fin) return; fin = true; i.remove(); b.hidden = false; if (v !== null && String(v) !== String(valor())) aplicar(v); };
    i.oninput = () => i.setCustomValidity('');
    i.onblur = () => cerrar(leer(i.value.trim()));
    i.onkeydown = e => {
      if (e.key === 'Escape') cerrar(null);
      if (e.key === 'Enter') { const v = leer(i.value.trim()); if (v === null) { i.setCustomValidity(error); i.reportValidity(); } else cerrar(v); }
    };
  };
}
editable($('fname'), () => S.name || '', t => t.replace(/\.cub$/i, '').trim() || null, 'Escribe un nombre.', name => cambiarDatos({ name }));
for (const p of ['p2', 'p3']) editable($(p), () => (S.prices && S.prices[p]) ?? '', t => /^\d+(\.\d{1,2})?$/.test(t) ? +t : null, 'Escribe un precio, por ejemplo 10.50.', v => cambiarDatos({ prices: { p2: null, p3: null, ...S.prices, [p]: v } }));
function nuevo() {
  if (S.dirty && !confirm('Hay cambios sin guardar. ¿Continuar?')) return;
  Object.assign(S, { lienzo: {}, capas: [new Map()], capa: 0, ver3d: false, name: null, id: null, prices: null, dirty: false, undo: [], redo: [] });
  Object.assign(cam, CAM0); recalc(); ui(); setZoom(0.1666); centerCell(0, 0); redraw();
}

/* ---------- Inicio ---------- */
{ const lh = localHojas(); if (lh) S.hojas = lh; }
window.addEventListener('DOMContentLoaded', () => {   // espera a ventas.js
  recalc(); sizeSpacer(); centerCell(0, 0); setColor('#ffffff'); redraw();
  if (sb) sb.auth.onAuthStateChange(() => setTimeout(() => pullSesion().catch(e => { if (!S.rol) fail(e); }), 0));
  requestAnimationFrame(() => { centerCell(0, 0); redraw(); });
});
