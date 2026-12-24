/* Synqalia · archivos y descargas (22/12/2026). Única puerta de la web a los archivos de empresa.
   Todo pasa por la función «archivos» del servidor: comprueba el acceso, aplica el límite por hora, deja constancia y,
   si la persona no tiene permiso de descarga, entrega el PDF con su nombre como marca de agua. Nunca hay enlaces al archivo.
   - verUrl(ref): página para verlo en pantalla (ver.html)
   - bajar(ref): descarga; si hace falta permiso, abre «Pedir descarga»
   - puedeExportar(clave, nombre): lo mismo para listados (CSV, imprimir…). El servidor lo registra. */
const URL_SB = 'https://bijxbyoahhbvvegvwrlu.supabase.co', KEY = 'sb_publishable_u7Zerof3GH6oB9XaNb-3lA_TmsJcYY6';
let propio = null;
export async function cliente() {
  if (window.__sb || window.__sqCliente) return window.__sb || window.__sqCliente;
  if (!propio) propio = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm').then((m) => m.createClient(URL_SB, KEY, { ...(window.__sqSbOpts || {}), auth: { autoRefreshToken: false, persistSession: true, detectSessionInUrl: false } }));
  return propio;
}
export const nombreDe = (ref) => { let n = String(ref || '').split('/').pop() || ''; try { n = decodeURIComponent(n); } catch (e) { /* tal cual */ } return n.replace(/^\d{10,}-/, '').replace(/_/g, ' ') || 'archivo'; };
export const verUrl = (ref, nombre) => 'ver.html?ref=' + encodeURIComponent(ref) + (nombre ? '&n=' + encodeURIComponent(nombre) : '');

// Llamada a una función del servidor con la sesión de la persona
export async function llamar(funcion, cuerpo) {
  const sb = await cliente();
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Tu sesión ha caducado. Vuelve a entrar.');
  const r = await fetch(URL_SB + '/functions/v1/' + funcion, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + data.session.access_token }, body: JSON.stringify(cuerpo) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.error || j.message || 'No se ha podido abrir el archivo'), { codigo: j.codigo, pendiente: j.pendiente, registrada: j.registrada }); }
  return r;
}
export async function traer(ref, op, nombre) {
  const pide = () => llamar('archivos', { op, ref, nombre: nombre || nombreDe(ref) });
  try { return await pide(); }
  catch (e) {
    // nóminas y contratos: huella o llave, y se vuelve a pedir
    if (e.codigo !== 'llave' || !(await (await import('./huella.js?v=20261224sil')).confirmar(e.registrada))) throw e;
    return pide();
  }
}
const FOTO = /\.(jpe?g|png|webp|gif|heic)$/i;
// Para que la propia aplicación use el archivo (fotos en pantalla, sellar o adjuntar una factura)
export async function urlInterna(ref) { return URL.createObjectURL(await (await traer(ref, FOTO.test(ref) ? 'miniatura' : 'proceso')).blob()); }
export async function borrar(ref) { await traer(ref, 'borrar'); }

export function guardar(blob, nombre) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre || 'archivo';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export async function bajar(ref, nombre) {
  const n = nombre || nombreDe(ref);
  try { guardar(await (await traer(ref, 'descargar', n)).blob(), n); return true; }
  catch (e) { if (e.codigo !== 'pedir') { await cuadro('No se ha podido descargar', e.message); return false; } await pedir(ref, n, e.pendiente); return false; }
}
export async function puedeExportar(clave, nombre) {
  const sb = await cliente(); const ref = 'export:' + clave;
  const { data, error } = await sb.rpc('archivo_autorizar', { p_ref: ref, p_accion: 'exportar', p_nombre: nombre });
  if (!error && data?.ok) return true;
  if (!error && data?.error === 'pedir') { await pedir(ref, nombre, data.pendiente); return false; }
  await cuadro('No se ha podido exportar', error ? error.message : data?.error === 'limite' ? 'Has abierto demasiados archivos en la última hora. Se ha avisado al administrador.' : 'Vuelve a entrar en Silaquia e inténtalo de nuevo.');
  return false;
}

/* ---------- cuadros ---------- */
export function monta(titulo, cuerpo) {
  if (!document.getElementById('sqd-css')) {
    const st = document.createElement('style'); st.id = 'sqd-css';
    st.textContent = `.sqd{border:0;border-radius:14px;padding:0;width:min(440px,calc(100vw - 32px));color:#1c2330;background:#fff;font:15px/1.5 Inter,system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.3)}
.sqd::backdrop{background:rgba(11,14,19,.5)}.sqd form{padding:22px;display:grid;gap:12px}.sqd h2{margin:0;font-size:18px}.sqd p{margin:0;color:#5a6474}
.sqd label{display:grid;gap:5px;font-weight:600;font-size:13px}.sqd textarea,.sqd input{font:inherit;font-weight:400;border:1px solid #cdd4de;border-radius:9px;padding:10px;background:#fff;color:#1c2330;resize:vertical}
.sqd .f{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}.sqd button{font:600 14px Inter,system-ui,sans-serif;border:1px solid #cdd4de;background:#fff;color:#1c2330;border-radius:9px;padding:10px 14px;min-height:42px;cursor:pointer}
.sqd button.p{background:#0b6b62;border-color:#0b6b62;color:#fff}.sqd button:disabled{opacity:.55}.sqd .e{color:#b4233a}`;
    document.head.appendChild(st);
  }
  const d = document.createElement('dialog'); d.className = 'sqd'; const f = document.createElement('form'); d.appendChild(f);
  const h = document.createElement('h2'); h.textContent = titulo; f.append(h, ...cuerpo); document.body.appendChild(d); d.showModal();
  return { d, f, fin: new Promise((ok) => d.addEventListener('close', () => { d.remove(); ok(); })) };
}
export const el = (t, p = {}) => Object.assign(document.createElement(t), p);
export function cuadro(titulo, texto) {
  const b = el('button', { className: 'p', textContent: 'Entendido' }); const pie = el('div', { className: 'f' }); pie.append(b);
  const m = monta(titulo, [el('p', { textContent: texto }), pie]); m.f.onsubmit = (e) => { e.preventDefault(); m.d.close(); };
  return m.fin;
}
export async function pregunta(titulo, texto, boton) {
  const no = el('button', { type: 'button', textContent: 'Cancelar' }), si = el('button', { className: 'p', textContent: boton }); const pie = el('div', { className: 'f' }); pie.append(no, si);
  const m = monta(titulo, [el('p', { textContent: texto }), pie]); let ok = false;
  no.onclick = () => m.d.close(); m.f.onsubmit = (e) => { e.preventDefault(); ok = true; m.d.close(); };
  await m.fin; return ok;
}
export async function pedir(ref, nombre, pendiente) {
  if (pendiente) return cuadro('Ya has pedido esta descarga', `El administrador tiene tu petición de «${nombre}». Te llegará un aviso cuando decida.`);
  const lab = el('label', { textContent: '¿Para qué lo necesitas?' }); const ta = el('textarea', { rows: 3, maxLength: 500, required: true, minLength: 3 }); lab.append(ta);
  const er = el('div', { className: 'e' }); er.setAttribute('role', 'alert');
  const no = el('button', { type: 'button', textContent: 'Cancelar' }), si = el('button', { className: 'p', textContent: 'Pedir descarga' }); const pie = el('div', { className: 'f' }); pie.append(no, si);
  const m = monta('Pedir permiso para descargar', [el('p', { textContent: `Para descargar «${nombre}» hace falta el permiso del administrador.` }), lab, er, pie]);
  no.onclick = () => m.d.close();
  let hecho = false;
  m.f.onsubmit = async (e) => {
    e.preventDefault(); si.disabled = true; er.textContent = '';
    try { const { error } = await (await cliente()).rpc('descarga_pedir', { p_ref: ref, p_nombre: nombre, p_motivo: ta.value }); if (error) throw error; hecho = true; m.d.close(); }
    catch (x) { er.textContent = x.message; si.disabled = false; }
  };
  await m.fin;
  if (hecho) await cuadro('Petición enviada', 'Se ha avisado al administrador. Te llegará un aviso cuando decida.');
}
