// lib/firma · lo que hace Silaquia con Pulima: conectar, mandar, seguir y guardar lo firmado. Sin dependencias de la plataforma: la base de
// datos llega como «rpc» (funciones SQL estándar) y los archivos como «archivos» (lib/storage). Lo usa la función «pulima» y las pruebas.
import { cifrar, descifrar } from '../cifrado.ts';
import * as P from './pulima.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
export interface Medios {
  rpc(funcion: string, args?: Record<string, unknown>): Promise<Any>;
  archivos: { subir(cubo: string, ruta: string, bytes: Uint8Array): Promise<string>; bajar(ref: string): Promise<Uint8Array>; borrar(ref: string): Promise<void> };
  avisosUrl: string; // dirección pública de la función; detrás va /avisos/<conexión>
  vueltaUrl: string; // página de Silaquia a la que vuelve Pulima después de «Permitir» (pulima.html)
}
export class Aviso extends Error {} // error para enseñar tal cual a quien usa la aplicación
export const MAX_PDF = 25 * 1024 * 1024, MAX_INTENTOS = 12;
const CORREO = /^[^@\s<>",;:]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export async function sha256(b: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource)), (x) => x.toString(16).padStart(2, '0')).join('');
}

/* ---------- conectar: cuando un administrador pega la clave o vuelve de Pulima con el permiso ---------- */
export async function conectar(m: Medios, empresa: string, email: string, pegada: unknown, conPermiso = false): Promise<P.Cuenta> {
  const clave = String(pegada ?? '').trim();
  if (!/^clave_(real|prueba)_[\w-]{20,100}$/.test(clave)) throw new Aviso('Eso no parece una clave de Pulima. Cópiala entera: empieza por «clave_real_» o por «clave_prueba_».');
  const id = crypto.randomUUID();
  let cuenta: P.Cuenta, secreto: string;
  try {
    cuenta = await P.verCuenta(clave);
    secreto = (await P.ponerAvisos(clave, `${m.avisosUrl}/avisos/${id}`)).secreto;
  } catch (e) {
    if (e instanceof P.ErrorPulima) throw new Aviso(e.estado === 401 ? 'Pulima no reconoce esa clave. Comprueba que la has copiado entera y que no la has desconectado allí.' : e.repetir ? 'Pulima no contesta ahora mismo. Prueba otra vez dentro de un rato.' : e.message);
    throw e;
  }
  await m.rpc('firma_ext_conectar', { p_company: empresa, p_email: email, p: { id, clave: await cifrar(clave), secreto: await cifrar(secreto), clave_final: clave.slice(-4), cuenta: cuenta.empresa, prueba: cuenta.prueba, con_permiso: conPermiso } });
  return cuenta;
}

/* ---------- «Activar»: ida a Pulima y vuelta con un código de un solo uso ---------- */
const enTexto = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const azar = () => enTexto(crypto.getRandomValues(new Uint8Array(32)));
const huella = (t: string) => sha256(new TextEncoder().encode(t));
export async function autorizar(m: Medios, empresa: string, email: string): Promise<string> {
  if (!P.puedeAutorizar()) throw new Aviso('La activación con un botón todavía no está disponible. Puedes conectar Pulima pegando la clave.');
  const estado = azar(), verificador = azar();
  const reto = enTexto(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verificador))));
  await m.rpc('firma_ext_autorizar', { p_company: empresa, p_email: email, p: { estado_sha256: await huella(estado), verificador: await cifrar(verificador) } });
  // A Pulima no le llega el nombre interno de la empresa, solo su huella: siempre la misma, para que volver a activar no cree otra conexión
  return P.urlAutorizar({ cuenta: await huella('silaquia:' + empresa), vuelta: m.vueltaUrl, estado, reto });
}
// Lo termina la misma persona que lo empezó, con su sesión: así nadie puede conectar aquí la cuenta de Pulima de otro con un enlace preparado
export async function terminarAutorizacion(m: Medios, empresa: string, email: string, d: { codigo: unknown; estado: unknown }): Promise<P.Cuenta> {
  const codigo = String(d.codigo ?? ''), estado = String(d.estado ?? '');
  const guardado = codigo && codigo.length <= 2000 && /^[\w-]{43}$/.test(estado) ? await m.rpc('firma_ext_autorizacion_usar', { p_company: empresa, p_email: email, p_estado: await huella(estado) }) : null;
  if (!guardado) throw new Aviso('Este permiso ya se ha usado o ha caducado. Vuelve a pulsar «Activar».');
  let clave: string;
  try { clave = await P.canjear({ codigo, verificador: await descifrar(guardado), vuelta: m.vueltaUrl }); }
  catch (e) {
    if (!(e instanceof P.ErrorPulima)) throw e;
    console.error('canje', e.estado, e.codigo);
    if (e.estado === 401) throw new Aviso('Falta terminar de configurar la activación con Pulima. Mientras tanto puedes pegar la clave a mano.');
    throw new Aviso(e.repetir ? 'Pulima no contesta ahora mismo. Vuelve a pulsar «Activar» dentro de un rato.' : 'Pulima no ha aceptado el permiso. Vuelve a pulsar «Activar».');
  }
  return await conectar(m, empresa, email, clave, true);
}

/* ---------- mandar un PDF desde la ficha ---------- */
export interface Firmante { nombre?: unknown; correo?: unknown; en_calidad_de?: unknown }
export function revisarFirmantes(xs: unknown) {
  if (!Array.isArray(xs) || !xs.length || xs.length > 20) throw new Aviso('Hacen falta entre 1 y 20 firmantes.');
  const vistos = new Set<string>();
  return (xs as Firmante[]).map((f, i) => {
    const nombre = String(f?.nombre ?? '').replace(/\s+/g, ' ').trim(), correo = String(f?.correo ?? '').trim().toLowerCase(), calidad = String(f?.en_calidad_de ?? '').replace(/\s+/g, ' ').trim();
    if (!nombre || nombre.length > 120 || calidad.length > 120) throw new Aviso(`Revisa el nombre del firmante ${i + 1}.`);
    if (!CORREO.test(correo) || correo.length > 254) throw new Aviso(`Revisa el correo de ${nombre}.`);
    if (vistos.has(correo)) throw new Aviso('Dos firmantes no pueden tener el mismo correo.');
    vistos.add(correo);
    return { orden: i + 1, nombre, correo, en_calidad_de: calidad || null, estado: 'pendiente' };
  });
}
export async function crear(m: Medios, empresa: string, email: string, d: { local: number; nombre: unknown; firmantes: unknown; pdf: Uint8Array }): Promise<number> {
  const nombre = String(d.nombre ?? '').replace(/\.pdf$/i, '').replace(/[\x00-\x1f\\/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
  if (!nombre) throw new Aviso('Escribe el nombre del documento.');
  const firmantes = revisarFirmantes(d.firmantes);
  if (d.pdf.length > MAX_PDF) throw new Aviso('El PDF pasa de 25 MB.');
  if (!new TextDecoder('latin1').decode(d.pdf.subarray(0, 1024)).includes('%PDF-')) throw new Aviso('El archivo no es un PDF.');
  // Ruta sin nombres ni correos
  const ref = await m.archivos.subir('firmas', `${empresa}/${d.local}/${crypto.randomUUID()}/original.pdf`, d.pdf);
  try {
    return Number(await m.rpc('firma_ext_crear', { p_company: empresa, p_email: email, p: { local_id: d.local, nombre, firmantes, original_ref: ref, original_sha256: await sha256(d.pdf) } }));
  } catch (e) {
    await m.archivos.borrar(ref).catch(() => {});
    if (/sin_conexion/.test((e as Error).message)) throw new Aviso('Tu empresa no tiene Pulima conectado.');
    throw e;
  }
}
export async function recordar(m: Medios, empresa: string, id: number): Promise<void> {
  const e = await m.rpc('firma_ext_leer', { p_company: empresa, p_id: id });
  if (!e?.externo_id || e.estado !== 'en_firma' || !e.clave) throw new Aviso('Este envío no está esperando ninguna firma.');
  try { await P.recordar(await descifrar(e.clave), e.externo_id); } catch (x) { throw x instanceof P.ErrorPulima ? new Aviso(x.message) : x; }
}

/* ---------- avisos de Pulima ---------- */
// Devuelve el estado HTTP. Solo apunta el trabajo: se contesta al momento y se pregunta después
export async function recibirAviso(m: Medios, conexion: string, cabecera: string | null, cuerpo: string): Promise<number> {
  if (!/^[0-9a-f-]{36}$/.test(conexion) || cuerpo.length > 10_000) return 404;
  const c = await m.rpc('firma_ext_conexion', { p_id: conexion });
  if (!c) return 404;
  if (!(await P.avisoBueno(cabecera, cuerpo, await descifrar(c.secreto)))) return 401;
  let a: Any; try { a = JSON.parse(cuerpo); } catch { return 400; }
  if (typeof a?.envio === 'string') await m.rpc('firma_ext_avisado', { p_company: c.company_id, p_externo: a.envio });
  return 200;
}

/* ---------- trabajador ---------- */
const cerrarFallido = (m: Medios, e: Any, mensaje: string) => m.rpc('firma_ext_sync', { p_company: e.company_id, p_id: e.id, p: { estado: 'fallido', mensaje } });

async function mandar(m: Medios, e: Any, ultimo: boolean) {
  if (e.cerrado_at) return; // retirado antes de salir
  if (e.externo_id) return consultar(m, e);
  if (!e.clave) return void await cerrarFallido(m, e, 'Pulima ya no está conectado.');
  const pdf = await m.archivos.bajar(e.original_ref);
  if (await sha256(pdf) !== e.original_sha256) return void await cerrarFallido(m, e, 'El documento guardado no coincide con su huella.');
  const clave = await descifrar(e.clave);
  let r: P.EnvioP;
  try {
    r = await P.enviar(clave, e.peticion, { nombre: e.nombre, referencia: e.referencia, firmantes: e.firmantes.map((f: Any) => ({ nombre: f.nombre, correo: f.correo, en_calidad_de: f.en_calidad_de ?? undefined, cajas: f.cajas?.length ? f.cajas : undefined })) }, pdf);
  } catch (x) {
    if (!(x instanceof P.ErrorPulima)) throw x;
    if (x.estado === 401) await m.rpc('firma_ext_clave_mal', { p_conexion: e.conexion_id, p_error: x.message });
    else if (x.repetir && !ultimo) throw x;
    return void await cerrarFallido(m, e, x.repetir ? 'Pulima no ha contestado. Antes de mandarlo otra vez, mira en Pulima si llegó a salir.' : x.message);
  }
  const aqui = await m.rpc('firma_ext_recibido', { p_company: e.company_id, p_id: e.id, p_externo: r.id });
  if (aqui === 'retirado') await quitar(clave, r.id);
}
async function quitar(clave: string, externo: string) {
  try { await P.retirar(clave, externo); } catch (x) { if (!(x instanceof P.ErrorPulima) || x.codigo !== 'envio_cerrado') throw x; } // ya estaba cerrado: manda lo que diga Pulima
}
async function guardar(m: Medios, e: Any, clave: string, tipo: 'firmado' | 'certificado', a: P.Archivo | null) {
  if (!a) throw new Error(`Pulima da el envío por completado sin ${tipo}`);
  const bytes = await P.bajar(clave, e.externo_id, tipo);
  if (await sha256(bytes) !== a.sha256) throw new Error(`el ${tipo} descargado no coincide con su huella`);
  // Los de un acuerdo van con los demás archivos del acuerdo, que es donde los busca su cierre
  const azar = crypto.randomUUID();
  return { ref: await m.archivos.subir(e.acuerdo_id ? 'acuerdos' : 'firmas', e.acuerdo_id ? `${e.company_id}/${e.acuerdo_id}/${tipo}-${azar}.pdf` : `${e.company_id}/${e.local_id}/${azar}/${tipo}.pdf`, bytes), sha: a.sha256 };
}
async function consultar(m: Medios, e: Any) {
  if (e.cerrado_at || !e.externo_id || !e.clave) return;
  const clave = await descifrar(e.clave);
  let r: P.EnvioP;
  try { r = await P.leer(clave, e.externo_id); } catch (x) {
    if (!(x instanceof P.ErrorPulima)) throw x;
    // La clave se ha anulado en Pulima: el envío sigue abierto allí y aquí se avisa. No se da por fallido lo que alguien puede estar firmando
    if (x.estado === 401) { await m.rpc('firma_ext_clave_mal', { p_conexion: e.conexion_id, p_error: x.message }); return void await m.rpc('firma_ext_sync', { p_company: e.company_id, p_id: e.id, p: { firmantes: e.firmantes } }); }
    if (x.estado === 404) return void await cerrarFallido(m, e, 'El envío ya no existe en Pulima.');
    throw x;
  }
  const p: Any = { estado: r.estado, mensaje: r.mensaje, prueba: r.prueba, caduca: r.caduca, firmantes: r.firmantes, historial: r.historial };
  const refs: string[] = [];
  let cerrado = false;
  try {
    if (r.estado === 'completado') {
      if (r.archivos.original?.sha256 !== e.original_sha256) throw new Error('lo firmado no es el documento que se mandó');
      const f = await guardar(m, e, clave, 'firmado', r.archivos.firmado); refs.push(f.ref);
      const c = await guardar(m, e, clave, 'certificado', r.archivos.certificado); refs.push(c.ref);
      Object.assign(p, { firmado_ref: f.ref, firmado_sha256: f.sha, certificado_ref: c.ref, certificado_sha256: c.sha });
    }
    cerrado = await m.rpc('firma_ext_sync', { p_company: e.company_id, p_id: e.id, p });
  } finally { if (!cerrado) for (const x of refs) await m.archivos.borrar(x).catch(() => {}); } // dos consultas a la vez: vale la primera
  if (e.conexion_error) await m.rpc('firma_ext_clave_mal', { p_conexion: e.conexion_id, p_error: null });
}
// Lo que sigue en firma pasa a la conexión nueva solo si su clave puede verlo: si es otra cuenta de Pulima, se queda donde está
async function traspasar(m: Medios, empresa: string, id: string) {
  const c = await m.rpc('firma_ext_conexion_leer', { p_company: empresa, p_id: id });
  if (!c?.externo || !c.nueva?.clave) return;
  try { await P.leer(await descifrar(c.nueva.clave), c.externo); } catch (x) { if (x instanceof P.ErrorPulima && x.estado === 404) return; throw x; }
  await m.rpc('firma_ext_traspasar', { p_company: empresa, p_de: id, p_a: c.nueva.id });
}
async function soltar(m: Medios, empresa: string, id: string) {
  const c = await m.rpc('firma_ext_conexion_leer', { p_company: empresa, p_id: id });
  if (!c?.clave || c.activa || c.abiertos) return;
  await P.soltar(await descifrar(c.clave));
  await m.rpc('firma_ext_olvidar', { p_company: empresa, p_id: id });
}
async function hacer(m: Medios, t: Any) {
  if (t.tipo === 'pulima.traspasar') return await traspasar(m, t.company_id, t.payload.conexion_id);
  if (t.tipo === 'pulima.soltar') return await soltar(m, t.company_id, t.payload.conexion_id);
  const e = await m.rpc('firma_ext_leer', { p_company: t.company_id, p_id: Number(t.payload?.envio_id) });
  if (!e) throw new Error('el envío no existe');
  if (t.tipo === 'pulima.enviar') await mandar(m, e, t.intentos >= MAX_INTENTOS);
  else if (t.tipo === 'pulima.retirar') { if (e.externo_id && !e.cerrado_at && e.clave) { await quitar(await descifrar(e.clave), e.externo_id); await consultar(m, e); } }
  else if (t.tipo === 'pulima.consultar') await consultar(m, e);
  else throw new Error('tipo desconocido');
}
export async function tick(m: Medios): Promise<{ id: number; tipo: string; error: string | null }[]> {
  const hechos = [];
  for (const t of await m.rpc('pulima_tomar_trabajos', { p_max: 10 }) || []) {
    let error: string | null = null;
    try { await hacer(m, t); } catch (x) { error = String((x as Error).message).slice(0, 500); console.error(t.tipo, error); }
    await m.rpc('pulima_trabajo_fin', { p_id: t.id, p_error: error, p_repetir: t.intentos < MAX_INTENTOS });
    hechos.push({ id: Number(t.id), tipo: t.tipo, error });
  }
  return hechos;
}
