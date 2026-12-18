'use strict';
/* ============ CUBI ART · Inventario, pedidos y contabilidad ============ */
const dinero = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hoy = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const fechaMx = f => f.split('-').reverse().join('/');
const leerDinero = id => { const v = $(id).value.trim(); return /^\d+(\.\d{1,2})?$/.test(v) ? +v : NaN; };
const leerEntero = v => /^-?\d+$/.test(v.trim()) ? +v : NaN;
const stock = n => n == null ? '–' : n < 0 ? `<b class="neg">faltan ${-n}</b>` : String(n);
const chip = hex => `<i class="chip" style="background:${esc(hex)}"></i>`;
const campo = (txt, input) => `<label class="lb">${txt}${input}</label>`;
const campoFecha = () => campo('Fecha', `<input class="fld" id="ff" type="date" value="${hoy()}">`);
const ERR_COSTO = 'Escribe cuánto costaron en total (0 si no quieres contarlo como gasto).';

// Abre una ventana que necesita sesión; si algo falla, avisa.
const abrir = fn => async () => { try { await currentUser(); await fn(); } catch (e) { fail(e); } };
const abrirInventario = abrir(verInventario), abrirPedidos = abrir(verPedidos);
$('logo').onclick = () => { if (S.rol === 'admin') ajustesForm(); };
$('btnInv').onclick = abrirInventario; $('btnPed').onclick = abrirPedidos; $('btnCon').onclick = abrir(verContabilidad); $('btnSol').onclick = abrir(verSolicitudes);

// Formulario estándar: `guardar` devuelve un texto si hay algo mal capturado.
function formulario(titulo, html, guardar, volver) {
  modal(`<h3>${titulo}</h3>${html}<div class="err" id="er"></div><div class="acts"><button class="pri" id="ok">Guardar</button><button id="no">Cancelar</button></div>`, 'narrow');
  const ok = $('ok'), er = $('er');
  $('no').onclick = volver;
  ok.onclick = async () => {
    ok.disabled = true; er.textContent = '';
    try { const err = await guardar(); if (err) er.textContent = err; else await volver(); }
    catch (e) { fail(e); } finally { ok.disabled = false; }
  };
}
async function accion(pregunta, fn, volver) { if (!confirm(pregunta)) return; try { await fn(); } catch (e) { fail(e); } await volver(); }

/* ---------- Inventario ---------- */
async function verInventario() {
  await pullHojas(); const compras = await listCompras();
  modal(`<h3>Inventario de hojas</h3><p class="hint">Arrastra una fila para cambiar el orden de la paleta.</p>
  <table class="tb"><thead><tr><th>Color</th><th class="n">Hojas</th><th></th></tr></thead><tbody id="inv">${S.hojas.map((h, i) => `<tr draggable="true" data-i="${i}"><td>${chip(h.hex)}${esc(h.name)}</td><td class="n">${stock(h.cantidad)}</td>
    <td class="n"><button class="small" data-a="comprar">Registrar compra</button> <button class="small" data-a="editar">Editar</button> <button class="small" data-a="borrar">Borrar</button></td></tr>`).join('') || '<tr><td colspan="3" class="muted">Sin hojas</td></tr>'}</tbody></table>
  <div class="acts"><button class="pri" id="add">Agregar hoja</button></div>
  <h4>Compras registradas</h4>
  <table class="tb"><thead><tr><th>Fecha</th><th>Color</th><th class="n">Hojas</th><th class="n">Costo</th><th></th></tr></thead><tbody id="com">${compras.map(c => `<tr><td>${fechaMx(c.fecha)}</td><td>${chip(c.hex)}${esc(c.hoja_name)}</td><td class="n">${c.cantidad}</td><td class="n">${dinero(c.costo)}</td><td class="n"><button class="small" data-id="${c.id}">Borrar</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Aún no hay compras.</td></tr>'}</tbody></table>`);
  $('add').onclick = () => hojaForm(null);
  const t = $('inv');
  t.onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const h = S.hojas[b.closest('tr').dataset.i];
    if (b.dataset.a === 'comprar') compraForm(h);
    else if (b.dataset.a === 'editar') hojaForm(h);
    else accion(`¿Borrar la hoja "${h.name}" y su conteo? Sus compras seguirán contando como gasto.`, () => borrarHoja(h.id), abrirInventario);
  };
  $('com').onclick = e => { const b = e.target.closest('button'); if (b) accion('¿Borrar esta compra? Se restarán sus hojas del inventario y su costo de los gastos.', () => rpc('eliminar_compra', { p_id: b.dataset.id }), abrirInventario); };
  let de = null;
  t.ondragstart = e => { const f = e.target.closest('tr'); if (!f) return; de = +f.dataset.i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(de)); };
  t.ondragend = () => { de = null; };
  t.ondragover = e => { if (de !== null) e.preventDefault(); };
  t.ondrop = async e => {
    const f = e.target.closest('tr'); if (!f || de === null) return; e.preventDefault(); const a = +f.dataset.i; if (a === de) return;
    const ids = S.hojas.map(h => h.id); ids.splice(a, 0, ids.splice(de, 1)[0]);
    try { await rpc('ordenar_hojas', { p_ids: ids }); } catch (er) { fail(er); } await abrirInventario();
  };
}
// h = hoja a editar, o null para agregar una.
function hojaForm(h) {
  formulario(h ? 'Editar hoja' : 'Agregar hoja', `<div class="crow"><input type="color" id="hc" aria-label="Color" value="${h ? h.hex : S.color}"><input class="fld" id="hn" placeholder="Nombre" value="${esc(h ? h.name : '')}" style="margin:0"></div>
    ${campo('Cantidad de hojas', `<input class="fld" id="hq" type="number" step="1" value="${h ? h.cantidad : ''}">`)}
    ${h ? '<p class="nota">Corrige aquí el conteo. No cambia los gastos: si compraste más, usa «Registrar compra».</p>'
      : campo('Costo total de esas hojas', '<input class="fld" id="hp" inputmode="decimal" placeholder="0.00">') + campoFecha() + '<p class="nota">El costo se suma a los gastos. Si ya tenías estas hojas, escribe 0.</p>'}`,
  async () => {
    const name = $('hn').value.trim(), hex = $('hc').value.toLowerCase(), cantidad = leerEntero($('hq').value);
    if (!name) return 'Escribe un nombre para la hoja.';
    const igual = S.hojas.find(x => (!h || x.id !== h.id) && x.hex.toLowerCase() === hex); if (igual) return `Ese color ya es la hoja "${igual.name}".`;
    if (isNaN(cantidad) || (cantidad < 0 && !(h && cantidad === h.cantidad))) return 'Escribe la cantidad de hojas (número entero).';
    if (h) { await editarHoja(h.id, cantidad === h.cantidad ? { name, hex } : { name, hex, cantidad }); return; }
    const costo = leerDinero('hp'); if (isNaN(costo)) return ERR_COSTO;
    if (!cantidad && costo) return 'Para registrar un costo, la cantidad debe ser mayor a 0.';
    if (!$('ff').value) return 'Elige una fecha.';
    await rpc('agregar_hoja', { p_name: name, p_hex: hex, p_cantidad: cantidad, p_costo: costo, p_fecha: $('ff').value });
  }, abrirInventario);
}
function compraForm(h) {
  formulario(`Compra de hojas: ${esc(h.name)}`, `${campo('Hojas compradas', '<input class="fld" id="hq" type="number" min="1" step="1">')}${campo('Costo total', '<input class="fld" id="hp" inputmode="decimal" placeholder="0.00">')}${campoFecha()}`,
  async () => {
    const cantidad = leerEntero($('hq').value), costo = leerDinero('hp');
    if (!(cantidad > 0)) return 'Escribe cuántas hojas compraste.';
    if (isNaN(costo)) return ERR_COSTO;
    if (!$('ff').value) return 'Elige una fecha.';
    await rpc('registrar_compra', { p_hoja: h.id, p_cantidad: cantidad, p_costo: costo, p_fecha: $('ff').value });
  }, abrirInventario);
}

/* ---------- Pedidos ---------- */
async function verPedidos() {
  await pullHojas(); const l = await listPedidos();
  modal(`<h3>Pedidos</h3><div class="acts top"><button class="pri" id="add">Nuevo pedido</button></div>
  <table class="tb"><thead><tr><th>Fecha</th><th>Diseño</th><th>Tamaño</th><th>Hojas usadas</th><th class="n">Costo</th><th class="n">Precio</th><th></th></tr></thead><tbody id="ped">${l.map(p => `<tr><td>${fechaMx(p.fecha)}</td><td>${esc(p.diseno)}</td><td>${p.tamano} cm</td>
    <td>${p.hojas.map(h => `<span class="uso" title="${esc(h.name)}">${chip(h.hex)}${esc(h.cantidad)}</span>`).join('')}</td><td class="n">${dinero(p.costo)}</td><td class="n">${dinero(p.precio)}</td><td class="n"><button class="small" data-id="${p.id}">Borrar</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Aún no hay pedidos.</td></tr>'}</tbody></table>`);
  $('add').onclick = abrir(pedidoForm);
  $('ped').onclick = e => { const b = e.target.closest('button'); if (b) accion('¿Borrar este pedido? Sus hojas vuelven al inventario y su precio se resta de las ganancias.', () => rpc('eliminar_pedido', { p_id: b.dataset.id }), abrirPedidos); };
}
async function pedidoForm() {
  await pullHojas(); const dibujos = await listDrawings();
  if (!dibujos.length) return alert('Primero guarda un dibujo para poder registrar un pedido.');
  let a = null, d = null, lineas = [];               // análisis, dibujo y hojas del diseño elegido
  formulario('Nuevo pedido', `${campo('Diseño', `<select class="fld" id="pd">${dibujos.map(x => `<option value="${x.id}" ${x.id === S.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`)}
    ${campo('Tamaño', '<select class="fld" id="pt"><option value="2x2">2x2 cm</option><option value="3x3">3x3 cm</option></select>')}
    <div class="two">${campo('Precio de venta', '<input class="fld" id="pp" inputmode="decimal">')}${campo('Costo estimado', '<input class="fld" id="pc" inputmode="decimal">')}</div>
    <div class="lb">Hojas que se descuentan</div><div id="pl" class="lineas"></div>${campoFecha()}
    <p class="nota">Usa la última versión guardada del dibujo. El costo es informativo: los gastos salen de las compras de hojas.</p>`,
  async () => {
    if (!a) return 'Espera a que cargue el diseño.';
    if (!lineas.length) return 'Ese dibujo está vacío.';
    const precio = leerDinero('pp'), costo = leerDinero('pc');
    if (isNaN(precio) || isNaN(costo)) return 'Escribe el precio y el costo (números).';
    if (!$('ff').value) return 'Elige una fecha.';
    const cant = [...lista.querySelectorAll('input')].map(i => leerEntero(i.value));
    if (cant.some(n => !(n >= 0))) return 'Revisa la cantidad de hojas (números enteros).';
    const hojas = lineas.map((l, i) => ({ hoja_id: l.hoja ? l.hoja.id : null, name: l.label, hex: l.hex, cantidad: cant[i] })).filter(x => x.cantidad);
    const faltan = lineas.filter((l, i) => l.hoja && cant[i] > l.hoja.cantidad).map(l => l.label);
    if (faltan.length && !confirm(`Según el inventario no alcanzan las hojas: ${faltan.join(', ')}. ¿Registrar el pedido de todos modos?`)) return 'Pedido sin registrar.';
    await rpc('registrar_pedido', { p_drawing: sel.value, p_diseno: dibujos.find(x => x.id === sel.value).name, p_tamano: tam.value, p_precio: precio, p_costo: costo, p_hojas: hojas, p_fecha: $('ff').value });
  }, abrirPedidos);
  const sel = $('pd'), tam = $('pt'), lista = $('pl'), pp = $('pp'), pc = $('pc');
  const llenar = () => {
    if (!a) return; const n = tam.value[0], sug = a.g['p' + n];
    pp.value = (d.prices && d.prices['p' + n]) ?? sug.venta ?? ''; pc.value = sug.gasto ?? ''; lineas = a.colors;
    lista.innerHTML = lineas.map(l => `<label>${chip(l.hex)}<span>${esc(l.label)}</span><small>${l.hoja ? 'hay ' + l.hoja.cantidad : 'no se descuenta'}</small><input type="number" min="0" step="1" value="${l['h' + n]}"></label>`).join('') || '<span class="muted">Sin cuadros</span>';
  };
  const cargar = async () => {
    const id = sel.value; a = null; lista.innerHTML = '<span class="muted">Cargando…</span>';
    try { const r = await loadDrawing(id); if (id !== sel.value) return; d = r; a = analyze(capasDe(d)); llenar(); } catch (e) { fail(e); }
  };
  sel.onchange = cargar; tam.onchange = llenar; await cargar();
}

/* ---------- Ajustes del negocio ---------- */
function ajustesForm() {
  const t = S.tarifa;
  formulario('Ajustes del negocio', `<div class="two">${campo('Costo por hoja', `<input class="fld" id="tc" inputmode="decimal" value="${t.costo ?? ''}">`)}${campo('Venta por hoja', `<input class="fld" id="tv" inputmode="decimal" value="${t.venta ?? ''}">`)}</div>
    <p class="nota">Con estos valores se calculan el gasto y la venta sugeridos en el análisis, al guardar y en los pedidos. No cambian precios ya guardados ni la contabilidad.</p>`,
  async () => {
    const costo = leerDinero('tc'), venta = leerDinero('tv');
    if (isNaN(costo) || isNaN(venta)) return 'Escribe el costo y la venta por hoja (números).';
    await guardarTarifa(costo, venta); S.tarifa = { costo, venta }; ui();
  }, closeM);
}

/* ---------- Contabilidad ---------- */
// Ganancias = precio de los pedidos. Gastos = costo de las compras de hojas (nunca el costo estimado del diseño).
async function verContabilidad() {
  const meses = await rpc('contabilidad'), suma = k => meses.reduce((t, m) => t + Number(m[k]), 0), g = suma('ganancias'), c = suma('gastos');
  const celda = n => `<td class="n ${n < 0 ? 'neg' : ''}">${dinero(n)}</td>`;
  modal(`<h3>Contabilidad</h3><div class="tiles"><div>Ganancias<b>${dinero(g)}</b><small>Precio de los pedidos</small></div><div>Gastos<b>${dinero(c)}</b><small>Compras de hojas</small></div><div>Balance<b class="${g < c ? 'neg' : ''}">${dinero(g - c)}</b><small>Ganancias menos gastos</small></div></div>
  <table class="tb"><thead><tr><th>Mes</th><th class="n">Ganancias</th><th class="n">Gastos</th><th class="n">Balance</th></tr></thead><tbody>${meses.map(m => `<tr><td>${fechaMx(m.mes)}</td>${celda(m.ganancias)}${celda(m.gastos)}${celda(m.ganancias - m.gastos)}</tr>`).join('') || '<tr><td colspan="4" class="muted">Aún no hay pedidos ni compras.</td></tr>'}</tbody></table>`);
}

/* ---------- Solicitudes de la página web ---------- */
// Llegan del formulario de la página. No hay pagos: se contacta al cliente por el medio que eligió.
const ESTADOS = ['nueva', 'contactada', 'cerrada'];
const MEDIO = { instagram: 'Instagram', whatsapp: 'WhatsApp', correo: 'Correo' };
// Fecha y hora locales de cuando llegó, por ejemplo 18/12/2026 4:35 p.m. (el folio es el que ve el cliente).
const fechaHora = t => new Date(t).toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' });
async function verSolicitudes() {
  const l = await listSolicitudes();
  modal(`<h3>Solicitudes de la página</h3><p class="hint">Pedidos y consultas que mandan los clientes. Contáctalos por el medio que eligieron; al cerrar la venta regístrala en Pedidos.</p>
  <table class="tb"><thead><tr><th>Fecha y hora</th><th>Folio</th><th>Cliente</th><th>Contacto</th><th>Modelo</th><th>Mensaje</th><th>Estado</th><th></th></tr></thead><tbody id="sol">${l.map(s => `<tr data-id="${s.id}"><td>${fechaHora(s.created_at)}</td><td><code>${s.id.slice(0, 8).toUpperCase()}</code></td><td>${esc(s.nombre)}</td>
    <td>${MEDIO[s.medio] || esc(s.medio)}: <b>${esc(s.contacto)}</b></td><td>${s.diseno ? esc(s.diseno) : '<span class="muted">Consulta</span>'}${s.tamano ? ` · ${esc(s.tamano)}` : ''}${s.cantidad > 1 ? ` · ${s.cantidad} pzas` : ''}${s.entrega ? `<br><small class="muted">${s.entrega === 'domicilio' ? 'A domicilio' : 'Punto de entrega'}</small>` : ''}</td>
    <td class="msg">${esc(s.mensaje || '')}</td><td><select class="estado" aria-label="Estado">${ESTADOS.map(e => `<option ${e === s.estado ? 'selected' : ''}>${e}</option>`).join('')}</select></td><td class="n"><button class="small">Borrar</button></td></tr>`).join('') || '<tr><td colspan="8" class="muted">Aún no hay solicitudes.</td></tr>'}</tbody></table>`);
  const t = $('sol');
  t.onchange = async e => { const id = e.target.closest('tr').dataset.id; try { await editarSolicitud(id, { estado: e.target.value }); } catch (er) { fail(er); await abrirSolicitudes(); } };
  t.onclick = e => { const b = e.target.closest('button'); if (b) accion('¿Borrar esta solicitud? No se puede deshacer.', () => borrarSolicitud(b.closest('tr').dataset.id), abrirSolicitudes); };
}
const abrirSolicitudes = abrir(verSolicitudes);
