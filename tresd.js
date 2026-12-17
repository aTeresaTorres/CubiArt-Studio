'use strict';
/* ============ CUBI ART · Capas y visor 3D ============ */
// Cada capa es un lienzo 2D. La capa 1 queda al fondo y cada capa nueva se pone al frente.
const MAX_CAPAS = 100;

/* ---------- Capas ---------- */
function irACapa(i) { if (stroke || !S.capas[i]) return; S.capa = i; recalc(); ui(); redraw(); }
function editarCapas(fn) { S.undo.push(snap()); S.redo = []; fn(); changed(); }
const CAPA_ACT = {
  agregar: () => S.capas.splice(++S.capa, 0, new Map()),
  duplicar: () => S.capas.splice(S.capa + 1, 0, new Map(S.cells)) && S.capa++,
  frente: () => { const [m] = S.capas.splice(S.capa, 1); S.capas.splice(++S.capa, 0, m); },
  fondo: () => { const [m] = S.capas.splice(S.capa, 1); S.capas.splice(--S.capa, 0, m); },
  borrar: () => { S.capas.splice(S.capa, 1); S.capa = Math.min(S.capa, S.capas.length - 1); }
};
function capasUI() {
  $('cv3').hidden = $('ayuda3d').hidden = !S.ver3d;
  $('btn3d').textContent = S.ver3d ? 'Volver a capas' : 'Ver en 3D'; $('btn3d').classList.toggle('on', S.ver3d);
  const n = S.capas.length, no = { agregar: n >= MAX_CAPAS, duplicar: n >= MAX_CAPAS, frente: S.capa === n - 1, fondo: S.capa === 0, borrar: n === 1 };
  document.querySelectorAll('#capas [data-c]').forEach(b => { b.disabled = no[b.dataset.c]; });
  $('clist').innerHTML = S.capas.map((m, i) => `<button data-i="${i}" class="${i === S.capa ? 'on' : ''}" ${i === S.capa ? 'aria-current="true"' : ''}><span>Capa ${i + 1}</span><small>${m.size}</small></button>`).reverse().join('');
}
document.querySelectorAll('#capas [data-c]').forEach(b => b.onclick = () => editarCapas(CAPA_ACT[b.dataset.c]));
$('clist').onclick = e => { const b = e.target.closest('button'); if (b) irACapa(+b.dataset.i); };
document.addEventListener('keydown', e => {
  if (S.ver3d || !M.hidden || e.target.tagName === 'INPUT' || (e.key !== 'PageUp' && e.key !== 'PageDown')) return;
  e.preventDefault(); irACapa(S.capa + (e.key === 'PageUp' ? 1 : -1));
});

/* ---------- Visor 3D (proyección ortogonal en canvas) ---------- */
const CAM0 = { giro: -0.6, alto: 0.45, zoom: 1 }, cam = { ...CAM0 };
// Caras del cubo: dirección, sus 4 esquinas y cuánto se aclara (+) u oscurece (-) el color.
const CARAS = [
  [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], -.2], [[-1, 0, 0], [[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]], -.2],
  [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], .22], [[0, 1, 0], [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]], -.35],
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], 0], [[0, 0, -1], [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], 0]];
function tono(hex, f) {
  const n = [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f); });
  return `rgb(${n})`;
}
// Ejes de la cámara: hacia la derecha (x), hacia abajo (y) y hacia quien mira (z) según cada eje del dibujo.
function ejes({ giro, alto }) {
  const c = Math.cos(giro), s = Math.sin(giro), C = Math.cos(alto), A = Math.sin(alto);
  return { x: [c, 0, s], y: [-s * A, C, c * A], z: [-s * C, -A, c * C] };
}
const punto = (a, p) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2];
// Caja que ocupa todo el dibujo, ya con espejo aplicado: [mínimo, máximo] por eje.
function caja() {
  const b = bounds(); if (!b) return null; const llenas = S.capas.map((m, i) => m.size ? i : -1).filter(i => i >= 0), u = [ux(b.x0), ux(b.x1)];
  return [[Math.min(...u), b.y0, llenas[0]], [Math.max(...u) + 1, b.y1 + 1, llenas[llenas.length - 1] + 1]];
}
// Dibuja los cubos con el centro de la caja en (ox, oy) y `px` píxeles por cubo.
// Si se pasa `reg`, anota cada cara dibujada (en orden) para saber después qué hay bajo el cursor.
// Sin cubos y con `reg`, dibuja un cubo transparente en (0, 0) de la capa activa para empezar.
function pintar3d(g, e, centro, ox, oy, px, reg) {
  const caras = CARAS.filter(([d]) => punto(e.z, d) > 1e-6), cubos = [], colores = new Map();
  S.capas.forEach((m, z) => { for (const [k, c] of m) {
    const [x, y] = k.split(',').map(Number), ve = caras.filter(([[dx, dy, dz]]) => { const o = S.capas[z + dz]; return !o || !o.has(K(x + (S.mirror ? -dx : dx), y + dy)); });
    if (ve.length) cubos.push({ p: [ux(x), y, z], c, ve, k, z });
  } });
  if (!cubos.length && reg) cubos.push({ p: [ux(0), 0, S.capa], c: null, ve: caras, k: K(0, 0), z: S.capa });
  // De atrás hacia adelante en cada eje: en una cuadrícula de cubos ese orden siempre tapa bien.
  const dir = e.z.map(v => v < 0 ? -1 : 1);
  cubos.sort((a, b) => (a.p[0] - b.p[0]) * dir[0] || (a.p[1] - b.p[1]) * dir[1] || (a.p[2] - b.p[2]) * dir[2]);
  g.strokeStyle = '#0b1e2d'; g.lineWidth = Math.max(.5, Math.min(2.5, px / 16)); g.lineJoin = 'round';
  for (const { p, c, ve, k, z } of cubos) for (const [d, esq, f] of ve) {
    const pts = esq.map(q => { const v = [p[0] + q[0] - centro[0], p[1] + q[1] - centro[1], p[2] + q[2] - centro[2]]; return [ox + punto(e.x, v) * px, oy + punto(e.y, v) * px]; });
    g.beginPath(); for (const [x, y] of pts) g.lineTo(x, y); g.closePath();
    if (c) { const id = c + f; if (!colores.has(id)) colores.set(id, tono(c, f)); g.fillStyle = colores.get(id); g.fill(); g.stroke(); }
    else { g.fillStyle = 'rgba(255,255,255,.45)'; g.fill(); g.setLineDash([6, 4]); g.stroke(); g.setLineDash([]); }
    if (reg) reg.push({ pts, k, z, d: [S.mirror ? -d[0] : d[0], d[1], d[2]], nuevo: !c });   // d: hacia dónde mira la cara, en coordenadas del dibujo
  }
}
let caras3d = [], raton = null;                     // caras de la última vista y posición del cursor sobre ella
const dentro = ([x, y], pts) => pts.every((a, i) => { const b = pts[(i + 1) % 4]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; })
  || pts.every((a, i) => { const b = pts[(i + 1) % 4]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) <= 0; });
const caraEn = p => { for (let i = caras3d.length - 1; i >= 0; i--) if (dentro(p, caras3d[i].pts)) return caras3d[i]; return null; };   // la de encima es la última dibujada
function draw3d() {
  const c = $('cv3'), w = c.width = c.clientWidth, h = c.height = c.clientHeight, g = c.getContext('2d');
  const b = caja() || [[ux(0), 0, S.capa], [ux(0) + 1, 1, S.capa + 1]], [a, z] = b, diag = Math.hypot(z[0] - a[0], z[1] - a[1], z[2] - a[2]);   // con la diagonal el tamaño no cambia al girar
  const reg = []; pintar3d(g, ejes(cam), a.map((v, i) => (v + z[i]) / 2), w / 2, h / 2, Math.min(w, h) * .9 / Math.max(diag, 4) * cam.zoom, reg); caras3d = reg;
  const f = raton && !giro && caraEn(raton);
  if (f) { g.beginPath(); for (const [x, y] of f.pts) g.lineTo(x, y); g.closePath(); g.strokeStyle = '#e8506a'; g.lineWidth = 3; g.stroke(); }
}
// Imagen recortada al dibujo, para exportar y para la miniatura.
function render3d(px, bg, camara) {
  const b = caja(); if (!b) return null; const [a, z] = b, e = ejes(camara), lado = eje => eje.reduce((t, v, i) => t + Math.abs(v) * (z[i] - a[i]), 0) * px + px / 4;
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.ceil(lado(e.x)); c.height = Math.ceil(lado(e.y));
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  pintar3d(g, e, a.map((v, i) => (v + z[i]) / 2), c.width / 2, c.height / 2, px); return c;
}
function zoom3d(z) { cam.zoom = clamp(z, .2, 8); ui(); redraw(); }
$('btn3d').onclick = () => { S.ver3d = !S.ver3d; raton = null; ui(); redraw(); };

/* ---------- Edición en la vista 3D ---------- */
// Clic: usa la herramienta sobre la cara. Clic derecho: quita el cubo. Los cambios se deshacen igual que en capas.
function editar3d(f, btn, shift) {
  const [x, y] = f.k.split(',').map(Number), color = f.nuevo ? null : S.capas[f.z].get(f.k);
  const cambio = fn => { S.undo.push(snap()); S.redo = []; fn(); changed(); };
  if (btn === 2 || S.tool === 'erase') { if (color) cambio(() => S.capas[f.z].delete(f.k)); return; }
  if (S.tool === 'pick') { if (color) setColor(color); return; }
  if (S.tool === 'bucket') { if (color && color !== S.color) cambio(() => relleno3d(f.k, f.z, color)); return; }
  if (f.nuevo) return cambio(() => S.capas[f.z].set(f.k, S.color));                       // primer cubo
  if (shift) { if (color !== S.color) cambio(() => S.capas[f.z].set(f.k, S.color)); return; }   // repinta ese cubo
  let z = f.z + f.d[2];                                                                     // cubo nuevo pegado a la cara
  if ((z < 0 || z >= S.capas.length) && S.capas.length >= MAX_CAPAS) return alert(`El dibujo ya tiene el máximo de ${MAX_CAPAS} capas.`);
  cambio(() => {
    if (z < 0) { S.capas.unshift(new Map()); z = 0; } else if (z === S.capas.length) S.capas.push(new Map());   // delante o detrás de todo: capa nueva
    S.capas[z].set(K(x + f.d[0], y + f.d[1]), S.color); S.capa = z;
  });
}
// Cubeta en 3D: cambia los cubos del mismo color que se tocan por una cara, en cualquier capa.
function relleno3d(k, z, de) {
  const q = [[k, z]], visto = new Set([z + ':' + k]);
  while (q.length) {
    const [c, cz] = q.pop(); S.capas[cz].set(c, S.color); const [x, y] = c.split(',').map(Number);
    for (const [n, nz] of [...DIRS.map(([dx, dy]) => [K(x + dx, y + dy), cz]), [c, cz - 1], [c, cz + 1]])
      if (S.capas[nz] && S.capas[nz].get(n) === de && !visto.has(nz + ':' + n)) { visto.add(nz + ':' + n); q.push([n, nz]); }
  }
}
let giro = null;                                    // arrastre que gira la vista: con la rueda presionada, o empezando fuera de los cubos
{
  const c = $('cv3'), pos = e => [e.offsetX, e.offsetY];
  c.onpointerdown = e => {
    if (e.button > 2) return; const f = e.button !== 1 && caraEn(pos(e));
    if (f) return editar3d(f, e.button, e.shiftKey);
    e.preventDefault(); c.setPointerCapture(e.pointerId); giro = [e.clientX, e.clientY]; c.classList.add('girando'); redraw();
  };
  c.onpointermove = e => {
    raton = pos(e);
    if (giro) { cam.giro += (e.clientX - giro[0]) * .01; cam.alto = clamp(cam.alto + (e.clientY - giro[1]) * .01, -Math.PI / 2, Math.PI / 2); giro = [e.clientX, e.clientY]; }
    redraw();
  };
  c.onpointerup = c.onpointercancel = () => { if (giro) { giro = null; c.classList.remove('girando'); redraw(); } };
  c.onpointerleave = () => { raton = null; redraw(); };
  c.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });   // evita el desplazamiento automático de la rueda
  c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('wheel', e => { e.preventDefault(); zoom3d(cam.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
}
