// Synqalia · función archivos: única puerta a los archivos de empresa (22/12/2026).
//   POST { op: 'ver' | 'descargar' | 'proceso' | 'miniatura' | 'borrar', ref: 'sq:<almacén>/<ruta>', nombre? } con la sesión de la persona.
//   POST { op: 'tick' } con cabecera x-cron-secret → revisa dispositivos nuevos y envía por correo las alertas y peticiones.
// El permiso, el límite por hora, el registro y las alertas están en SQL (archivo_autorizar); aquí solo se sirven los bytes.
// Sin permiso de descarga, el PDF sale con el nombre de la persona y la hora como marca de agua. Nunca se da un enlace.
// Portable: fetch, PostgreSQL y lib/storage. Variables: SEGURIDAD_CRON_SECRET (opcional; si no, seguridad_secretos).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { PDFDocument, StandardFonts, degrees, rgb } from 'npm:pdf-lib@1.17.1';
import { clienteServicio, usuarioDePeticion } from '../_shared/auth.ts';
import { almacen, deRef } from '../_shared/storage.ts';
import { enviarCorreo } from '../_shared/correo.ts';
import { env } from '../_shared/env.ts';

const cors = {
  'Access-Control-Allow-Origin': 'https://app.synqalia.com',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const TIPOS: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
const ext = (r: string) => (r.split('.').pop() || '').toLowerCase();
const ERR: Record<string, [string, number]> = {
  sin_sesion: ['Inicia sesión', 401], sin_permiso: ['No tienes acceso a este archivo', 403], pedir: ['Necesitas permiso del administrador para descargar', 403],
  llave: ['Confirma con tu huella o llave de seguridad', 403],
  limite: ['Has abierto demasiados archivos en la última hora. Se ha avisado al administrador.', 429], accion: ['Acción desconocida', 400], referencia: ['Archivo no válido', 400],
};

async function conMarca(bytes: Uint8Array, texto: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const f = await doc.embedFont(StandardFonts.Helvetica);
  const t = texto.replace(/[^\x20-\x7e\u00a0-\u00ff]/g, ''); // la fuente estándar solo tiene letras latinas
  for (const p of doc.getPages()) {
    const { width, height } = p.getSize(); const tam = Math.max(9, Math.min(width, height) / 42);
    const w = f.widthOfTextAtSize(t, tam);
    for (let y = height * 0.08; y < height; y += height / 5) for (let x = -w * 0.1; x < width; x += w + 40) {
      p.drawText(t, { x, y, size: tam, font: f, color: rgb(0.35, 0.38, 0.45), opacity: 0.22, rotate: degrees(24) });
    }
  }
  return await doc.save();
}

async function tick(req: Request) {
  const db = clienteServicio();
  const secreto = env('SEGURIDAD_CRON_SECRET') || (await db.from('seguridad_secretos').select('valor').eq('clave', 'cron').maybeSingle()).data?.valor;
  if (!secreto || req.headers.get('x-cron-secret') !== secreto) return json({ error: 'No autorizado' }, 401);
  const { data: cola, error } = await db.rpc('seguridad_correos');
  if (error) throw error;
  const hechos = new Map<string, boolean>(); let enviados = 0;
  // deno-lint-ignore no-explicit-any
  for (const c of (cola || []) as any[]) {
    const k = `${c.clase}:${c.id}`;
    try { await enviarCorreo({ para: c.para, asunto: c.asunto, texto: c.texto, desde: c.para }); enviados++; hechos.set(k, hechos.get(k) ?? true); }
    catch (e) { console.error('correo de seguridad', k, (e as Error).message); hechos.set(k, false); }
  }
  for (const [k, ok] of hechos) if (ok) { const [clase, id] = k.split(':'); await db.rpc('seguridad_correo_hecho', { p_clase: clase, p_id: Number(id) }); }
  return json({ enviados });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    if (b.op === 'tick') return await tick(req);
    if (!['ver', 'descargar', 'proceso', 'miniatura', 'borrar'].includes(b.op)) return json({ error: 'Acción desconocida' }, 400);
    const u = await usuarioDePeticion(req);
    if (!u || u === 'no_miembro') return json({ error: 'Inicia sesión' }, 401);
    const ref = String(b.ref || '');
    // Un tipo que no se puede enseñar con marca de agua no se entrega como «ver»
    if (b.op === 'ver' && !TIPOS[ext(ref)]) return json({ error: 'Este tipo de archivo no se puede ver en pantalla', codigo: 'sin_vista' }, 415);
    // Se pregunta con la sesión de la persona: el permiso lo decide la base de datos
    const suyo = createClient(env('SUPABASE_URL')!, env('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: 'Bearer ' + u.token } } });
    const { data: a, error } = await suyo.rpc('archivo_autorizar', { p_ref: ref, p_accion: b.op, p_nombre: b.nombre ? String(b.nombre) : null });
    if (error) throw error;
    if (!a?.ok) { const [m, s] = ERR[a?.error] || ['No se ha podido abrir', 400]; return json({ error: m, codigo: a?.error, pendiente: !!a?.pendiente, registrada: !!a?.registrada }, s); }
    const db = clienteServicio();
    if (b.op === 'borrar') { await almacen(db).borrar(ref); return json({ ok: true }); }
    let bytes = await almacen(db).bajar(ref);
    const tipo = TIPOS[ext(deRef(ref)!.path)] || 'application/octet-stream';
    let marca = 'no';
    if (a.marca && tipo === 'application/pdf') {
      const hora = new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' });
      // Un PDF protegido o dañado no admite marca: sin marca no se entrega, hay que pedir la descarga
      try { bytes = await conMarca(bytes, `${a.persona} · ${hora}`); marca = 'si'; }
      catch (e) { console.error('marca', (e as Error).message); return json({ error: 'Este PDF está protegido y no se puede ver con marca de agua', codigo: 'sin_vista' }, 415); }
    }
    return new Response(bytes as unknown as BodyInit, { headers: { ...cors, 'Content-Type': tipo, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Marca': marca } });
  } catch (e) {
    console.error(e);
    return json({ error: 'No se ha podido abrir el archivo' }, 500);
  }
});
