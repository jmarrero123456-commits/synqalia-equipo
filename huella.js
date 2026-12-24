/* Synqalia · huella, cara o llave física para abrir nóminas y contratos (22/12/2026).
   Estándar WebAuthn / FIDO2: el dispositivo firma un reto y la función «llave» lo comprueba. La huella no sale del dispositivo.
   - confirmar(registrada): pide la huella (o registra la primera); true si la sesión queda confirmada 10 minutos
   - registrar(): añade otro dispositivo · lista() y quitar(id): para la pantalla de seguridad */
import { cliente, llamar, monta, cuadro, el } from './archivos.js?v=20261224sil';

const de64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const a64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const hay = () => !!(window.PublicKeyCredential && navigator.credentials);
const servidor = async (cuerpo) => (await llamar('llave', cuerpo)).json();
// Identificador (público) de la llave de este navegador
const recuerda = (id) => { try { localStorage.setItem('sq-llave', id); } catch (e) { /* sin almacén */ } };
export const conocida = () => { try { return localStorage.getItem('sq-llave'); } catch (e) { return null; } };
export const texto = (e) => e.name === 'NotAllowedError' ? 'Se ha cancelado o ha pasado el tiempo. Inténtalo otra vez.' : e.name === 'InvalidStateError' ? 'Este dispositivo ya está registrado.'
  : e.name === 'NotSupportedError' ? 'Este dispositivo no permite usar huella ni llave.' : e.message || String(e);
const equipo = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Windows/.test(u) ? 'PC con Windows' : /Mac/.test(u) ? 'Mac' : 'Dispositivo'; };

// para: «uso» (nóminas y contratos) o «app» (desbloquear Synqalia)
export async function firmar(para = 'uso') {
  const o = await servidor({ op: para });
  const c = await navigator.credentials.get({ publicKey: { ...o, challenge: de64(o.challenge), allowCredentials: (o.allowCredentials || []).map((x) => ({ ...x, id: de64(x.id) })) } });
  const r = c.response;
  await servidor({ op: para + '_fin', respuesta: { id: c.id, rawId: a64(c.rawId), type: c.type, clientExtensionResults: c.getClientExtensionResults(), response: {
    clientDataJSON: a64(r.clientDataJSON), authenticatorData: a64(r.authenticatorData), signature: a64(r.signature), userHandle: r.userHandle ? a64(r.userHandle) : undefined } } });
  recuerda(c.id);
}
// propio: solo el lector o PIN de este dispositivo, sin ofrecer llaves físicas
export async function crear(nombre = equipo(), propio = false) {
  const o = await servidor({ op: 'alta', propio });
  const c = await navigator.credentials.create({ publicKey: { ...o, ...(propio ? { hints: ['client-device'] } : {}), challenge: de64(o.challenge), user: { ...o.user, id: de64(o.user.id) }, excludeCredentials: (o.excludeCredentials || []).map((x) => ({ ...x, id: de64(x.id) })) } });
  const r = c.response;
  await servidor({ op: 'alta_fin', nombre, respuesta: { id: c.id, rawId: a64(c.rawId), type: c.type, clientExtensionResults: c.getClientExtensionResults(), response: {
    clientDataJSON: a64(r.clientDataJSON), attestationObject: a64(r.attestationObject), transports: r.getTransports ? r.getTransports() : [] } } });
  recuerda(c.id);
}
// Sin conexión el servidor no puede comprobar nada ni entregar datos: la firma solo sirve para volver a ver lo que ya estaba en pantalla.
export async function firmarSinRed() {
  await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: de64(conocida()) }], userVerification: 'required' } });
}

async function dialogo({ titulo, ayuda, boton, campo, accion }) {
  if (!hay()) { await cuadro('Este navegador no permite usar la huella', 'Abre Silaquia en Chrome, Edge o Safari actualizados.'); return false; }
  const er = el('div', { className: 'e' }); er.setAttribute('role', 'alert');
  const no = el('button', { type: 'button', textContent: 'Cancelar' }), si = el('button', { className: 'p', textContent: boton }); const pie = el('div', { className: 'f' }); pie.append(no, si);
  const partes = [el('p', { textContent: ayuda })]; let i;
  if (campo) { const l = el('label', { textContent: 'Nombre de este dispositivo' }); i = el('input', { maxLength: 60, required: true, value: equipo() }); l.append(i); partes.push(l); }
  const m = monta(titulo, [...partes, er, pie]); no.onclick = () => m.d.close();
  let ok = false;
  // el navegador solo enseña la petición de huella tras una pulsación
  m.f.onsubmit = async (e) => {
    e.preventDefault(); si.disabled = true; er.textContent = '';
    try { await accion(i?.value); ok = true; m.d.close(); } catch (x) { er.textContent = texto(x); si.disabled = false; }
  };
  si.focus();
  await m.fin; return ok;
}
const usar = () => dialogo({ titulo: 'Confirma que eres tú', ayuda: 'Las nóminas y los contratos se abren con tu huella, tu cara o tu llave de seguridad. Te servirá para los próximos 10 minutos.', boton: 'Confirmar', accion: () => firmar() });
const alta = () => dialogo({ titulo: 'Registra tu huella o llave', ayuda: 'Las nóminas y los contratos se abren con la huella, la cara o el PIN de tu dispositivo, o con una llave de seguridad. Silaquia no recibe tu huella.', boton: 'Registrar', campo: true, accion: (nombre) => crear(nombre) });

// con llaves en otros dispositivos pero no en este, se puede usar la de otro (el navegador enseña un QR) o registrar este tras escribir el código
export const confirmar = (registrada) => registrada ? usar() : alta();
export async function lista() { const { data, error } = await (await cliente()).rpc('mis_llaves'); if (error) throw error; return data; }
export async function registrar() { const l = await lista(); if (l.llaves.length && !l.vigente && !(await usar())) return false; return alta(); }
export async function quitar(id) {
  if (!(await lista()).vigente && !(await usar())) return false;
  const { error } = await (await cliente()).rpc('llave_quitar', { p_id: id }); if (error) throw error; return true;
}
