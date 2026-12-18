'use strict';
/* ============ CUBI ART · Datos (Supabase) ============ */
const SUPABASE_URL = 'https://ejltetirczsegknskbro.supabase.co';
const SUPABASE_KEY = 'sb_publishable_-YN86m4b2vQ91IRRApX1BA_ykzNNAnU';
const sb = window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;

// Códigos de "falta una tabla, columna o función": el esquema SQL no está al día.
const ESQUEMA_VIEJO = ['42703', '42P01', '42883', 'PGRST202', 'PGRST204', 'PGRST205'];
function fail(e) {
  if (e && e.silent) return;
  if (e && ESQUEMA_VIEJO.includes(e.code)) return alert('La base de datos no está actualizada. Ejecuta supabase-schema.sql en el editor SQL de Supabase y recarga la página.');
  alert('Error con la base de datos: ' + ((e && e.message) || e));
}

async function currentUser() {
  if (!sb) throw new Error('no hay conexión. Revisa tu internet y recarga la página.');
  const { data: { user } } = await sb.auth.getUser();
  if (user) return user;
  const email = prompt('Escribe tu correo para iniciar sesión (te llegará un enlace):');
  if (!email) throw { silent: true };
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split('#')[0] } });
  if (error) throw error;
  alert('Te enviamos un enlace al correo. Ábrelo, vuelve a esta página e intenta de nuevo.');
  throw { silent: true };
}
async function db(consulta) { const { data, error } = await consulta; if (error) throw error; return data; }

/* ---------- Dibujos ---------- */
// Con id actualiza ese registro; sin id crea uno nuevo. Devuelve el id.
async function saveDrawing(id, name, data, thumb) {
  const user = await currentUser();
  const q = id ? sb.from('drawings').update({ name, data, thumb }).eq('id', id)
               : sb.from('drawings').insert({ user_id: user.id, name, data, thumb });
  return (await db(q.select('id').single())).id;
}
async function loadDrawing(id) { return (await db(sb.from('drawings').select('data').eq('id', id).single())).data; }
async function listDrawings() { await currentUser(); return db(sb.from('drawings').select('id,name,thumb,publicado,descripcion,foto,instagram').order('updated_at', { ascending: false })); }
const editarDibujo = (id, cambios) => db(sb.from('drawings').update(cambios).eq('id', id).select('id').single());
const borrarDibujo = id => db(sb.from('drawings').delete().eq('id', id));

/* ---------- Fotos para la página web (solo admin) ---------- */
// Reduce la foto (lado mayor de 1200 px, JPG) antes de subirla, para que la página cargue rápido.
async function reducirFoto(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1200 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, mal) => c.toBlob(b => b ? ok(b) : mal(new Error('No se pudo leer la foto.')), 'image/jpeg', .85));
}
const rutaFoto = url => url && url.includes('/fotos/') ? decodeURIComponent(url.split('/fotos/')[1].split('?')[0]) : null;
// Sube la foto, la pone en el dibujo y borra la anterior. Devuelve la dirección pública.
async function subirFoto(id, file, anterior) {
  const ruta = `${id}/${Date.now()}.jpg`, { error } = await sb.storage.from('fotos').upload(ruta, await reducirFoto(file), { contentType: 'image/jpeg' });
  if (error) throw error;
  const url = sb.storage.from('fotos').getPublicUrl(ruta).data.publicUrl;
  await editarDibujo(id, { foto: url });
  if (rutaFoto(anterior)) await sb.storage.from('fotos').remove([rutaFoto(anterior)]);   // si falla, solo queda un archivo sin usar
  return url;
}
async function quitarFoto(id, anterior) {
  await editarDibujo(id, { foto: null });
  if (rutaFoto(anterior)) await sb.storage.from('fotos').remove([rutaFoto(anterior)]);
}

/* ---------- Inventario de hojas (= paleta) ---------- */
// localStorage solo guarda una copia para mostrar la paleta sin sesión; la fuente real es la tabla `hojas`.
const LSH = 'cubiart.hojas';
const localHojas = () => { try { const l = JSON.parse(localStorage.getItem(LSH)); return Array.isArray(l) && l.length ? l : null; } catch { return null; } };

const leerHojas = () => db(sb.from('hojas').select('id,name,hex,cantidad').order('position'));
let turno = Promise.resolve();                     // una lectura a la vez: gana la última y la paleta no se siembra dos veces
const enTurno = fn => { const r = turno.then(fn); turno = r.catch(() => {}); return r; };
const pullHojas = () => enTurno(bajarHojas), pullSesion = () => enTurno(bajarSesion);

// Rol de la sesión: 'admin' (está en la tabla `admins`), 'cliente' (cualquier otra cuenta) o null (sin sesión).
// Aquí solo decide qué se muestra; quien protege los datos del negocio son las políticas de Supabase.
async function bajarSesion() {
  const { data: { session } } = await sb.auth.getSession();
  const rol = !session ? null : (await db(sb.from('admins').select('user_id'))).length ? 'admin' : 'cliente';
  if (S.rol === 'admin' && rol !== 'admin') closeM();
  S.rol = rol; ui();
  try { const [t] = await rpc('tarifa'); S.tarifa = { costo: t.costo_hoja, venta: t.venta_hoja }; ui(); } catch (e) { if (rol) throw e; }
  try { await bajarHojas(); } catch (e) { if (rol) throw e; }      // sin sesión basta la paleta de respaldo
}
async function bajarHojas() {
  if (!sb) return; let l;
  if (S.rol === 'admin') {
    l = await leerHojas();
    if (!l.length && S.hojas.length) {             // primera vez: sube la paleta con 0 hojas de cada color
      const user = await currentUser();
      await db(sb.from('hojas').insert(S.hojas.map((h, i) => ({ user_id: user.id, name: h.name, hex: h.hex, position: i }))));
      l = await leerHojas();
    }
  } else {                                         // los demás usan los colores del negocio, sin cantidades
    l = await rpc('paleta'); if (!l.length) l = S.hojas.map(({ name, hex }) => ({ name, hex }));
  }
  S.hojas = l; localStorage.setItem(LSH, JSON.stringify(l.map(({ name, hex }) => ({ name, hex })))); ui();
}
async function cerrarSesion() {
  if (S.dirty && !confirm('Hay cambios sin guardar. ¿Cerrar sesión de todos modos?')) return;
  const { error } = await sb.auth.signOut(); if (error) return fail(error);
  location.reload();
}
const editarHoja = (id, cambios) => db(sb.from('hojas').update(cambios).eq('id', id).select('id').single());
const borrarHoja = id => db(sb.from('hojas').delete().eq('id', id));

/* ---------- Compras, pedidos y contabilidad ---------- */
const listCompras = () => db(sb.from('compras').select('id,hoja_name,hex,cantidad,costo,fecha').order('fecha', { ascending: false }).order('created_at', { ascending: false }));
const listPedidos = () => db(sb.from('pedidos').select('id,diseno,tamano,precio,costo,hojas,fecha').order('fecha', { ascending: false }).order('created_at', { ascending: false }));
// Lo que mueve inventario y dinero a la vez va en funciones SQL: se aplica completo o no se aplica.
const rpc = (nombre, args) => db(sb.rpc(nombre, args));
// Solicitudes que llegan desde la página web (solo el admin las ve).
const listSolicitudes = () => db(sb.from('solicitudes').select('*').order('created_at', { ascending: false }));
const editarSolicitud = (id, cambios) => db(sb.from('solicitudes').update(cambios).eq('id', id).select('id').single());
const borrarSolicitud = id => db(sb.from('solicitudes').delete().eq('id', id));
const guardarTarifa = (costo_hoja, venta_hoja) => db(sb.from('ajustes').update({ costo_hoja, venta_hoja }).eq('unico', true).select('unico').single());
