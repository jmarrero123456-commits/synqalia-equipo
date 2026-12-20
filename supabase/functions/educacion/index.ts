// Synqalia · función «educacion» (20/12/2026): envía en segundo plano los correos del grupo Educación.
//
//   POST /educacion { op: "tick" } con cabecera x-cron-secret → pasada cada 5 minutos (edu_tick_llamar, pg_cron)
//   POST /educacion { op: "enviar" } con la sesión de Synqalia (equipo de Formación) → la misma pasada, ya
//
// Qué hace la pasada:
//   1. Programa los recordatorios de 7, 2 y 1 día antes (edu_programar_recordatorios).
//   2. Envía un lote de la cola edu_envios: convocatorias, recordatorios de plazas libres, confirmaciones de inscripción,
//      recordatorios a inscritos y avisos de cambio o cancelación. Cada destinatario recibe su correo por separado.
//   La base de datos pone los correos en cola; aquí solo se envían (nunca dentro de una petición web de la app).
//
// Portable: solo fetch y PostgreSQL (supabase-js como cliente SQL; en un servidor propio, un cliente pg).
// El correo sale por lib/correo (_shared/correo.ts): buzón de sistema si está configurado (SMTP/Scaleway) o, si no,
// desde el Microsoft 365 de quien programó la formación o envió la convocatoria.
// Variables de entorno: APP_URL (opcional), EDU_CRON_SECRET (opcional; si no, edu_ajustes.cron_secret).
import { clienteServicio, usuarioDePeticion } from "../_shared/auth.ts";
import { env } from "../_shared/env.ts";
import { correoSistema, enviarCorreo } from "../_shared/correo.ts";

const APP_URL = (env("APP_URL") || "https://app.synqalia.com").replace(/\/$/, "");
const LOTE = 40;          // correos por pasada (la pasada es corta; la siguiente sigue con el resto)
const MAX_INTENTOS = 5;

const db = clienteServicio();
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

/* ---------- fechas y horario (Canarias = Península − 1 h todo el año) ---------- */
const fecha = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Madrid" });
const dias = (s: any) => s.inicio === s.fin ? fecha(s.inicio) : `${fecha(s.inicio)} → ${fecha(s.fin)} (${(s.dias || []).length} días)`;
const mover = (t: string, h: number) => { const [H, M] = t.split(":").map(Number); const m = ((H + h) * 60 + M + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
function horaEn(s: any, region: string) {
  if (!s.hora_inicio) return "";
  const d = (s.zona_horaria || "peninsula") === region ? 0 : region === "canarias" ? -1 : 1;
  return `${mover(s.hora_inicio.slice(0, 5), d)}${s.hora_fin ? "–" + mover(s.hora_fin.slice(0, 5), d) : ""} h`;
}
function horario(s: any, region?: string | null) {
  if (!s.hora_inicio) return s.horario_texto || "";
  if (region) return horaEn(s, region) + (region === "canarias" ? " (hora canaria)" : "");
  return `${horaEn(s, "peninsula")} Península · ${horaEn(s, "canarias")} Canarias`;
}
const formador = (r: any) => !r ? "" : r.tipo === "colaborador" ? r.empresa : `${r.nombre} ${r.apellidos}`.trim();

function bloque(s: any, rec: Record<string, any>, region?: string | null) {
  const l = [`• ${s.titulo}`, `  ${dias(s)}`];
  const h = horario(s, region); if (h) l.push(`  Horario: ${h}`);
  l.push(`  ${s.online ? "Online" : s.lugar || "Presencial"}${s.recurso_id && rec[s.recurso_id] ? " · " + formador(rec[s.recurso_id]) : ""}`);
  if (s.modelo) l.push(`  Modelo: ${s.modelo}`);
  if ((s.llevar || []).length) l.push(`  Hay que llevar: ${s.llevar.join(", ")}`);
  return l.join("\n");
}

/* ---------- textos ---------- */
function componer(e: any, ctx: { s?: any; ses?: any[]; conv?: any; ins?: any; rec: Record<string, any>; region?: string | null; libres?: Record<string, number> }) {
  const { s, ins, rec, region } = ctx;
  const enlaceS = s ? `${APP_URL}/formacion.html?s=${s.token}` : "";
  const hola = ins ? `Hola, ${String(ins.persona).split(" ")[0]}:` : "Hola:";
  switch (e.tipo) {
    case "convocatoria":
    case "recordatorio": {
      const c = ctx.conv, ses = ctx.ses || [];
      const asunto = c.asunto || (e.tipo === "recordatorio" ? "Últimas plazas en formación" : "Nueva convocatoria de formación");
      const lista = ses.map((x) => bloque(x, rec) + `\n  Plazas libres: ${ctx.libres?.[x.id] ?? "—"}`).join("\n\n");
      return { asunto, texto: `Hola:\n\n${c.intro}\n\n${lista}\n\nInscribe a tu equipo aquí (sin usuario ni contraseña):\n${APP_URL}/formacion.html?c=${c.token}\n\nLas plazas se asignan por orden de inscripción hasta completar el cupo; después se pasa a lista de espera.\n\nEquipo de Formación` };
    }
    case "confirmacion":
      return { asunto: `Inscripción confirmada: ${s.titulo}`, texto: `${hola}\n\nTe hemos apuntado a esta formación:\n\n${bloque(s, rec, region)}\n\nTe recordaremos la fecha unos días antes. Si no puedes asistir, avisa cuanto antes a tu responsable para que otra persona aproveche la plaza.\n\nDetalle de la formación: ${enlaceS}\n\nEquipo de Formación` };
    case "rec7": case "rec2": case "rec1": {
      const cuando = e.tipo === "rec1" ? "mañana" : e.tipo === "rec2" ? "pasado mañana" : "la semana que viene";
      return { asunto: `Recordatorio: ${s.titulo} es ${cuando}`, texto: `${hola}\n\nTe recordamos que ${cuando} tienes formación:\n\n${bloque(s, rec, region)}\n\n${s.modelo ? "No olvides confirmar tu modelo. " : ""}Si no puedes asistir, avísanos para dar la plaza a otra persona.\n\nEquipo de Formación` };
    }
    case "cambio":
      return { asunto: `Cambio en la formación: ${s.titulo}`, texto: `${hola}\n\nHa cambiado la fecha, el horario o el lugar de una formación en la que estás inscrito/a. Así queda:\n\n${bloque(s, rec, region)}\n\nSi con el cambio no puedes asistir, avísanos cuanto antes.\n\nEquipo de Formación` };
    case "cancelacion":
      return { asunto: `Formación cancelada: ${s.titulo}`, texto: `${hola}\n\nSentimos comunicarte que se ha cancelado esta formación:\n\n${bloque(s, rec, region)}\n\nTe avisaremos cuando haya una nueva fecha.\n\nEquipo de Formación` };
  }
  throw new Error("Tipo de correo desconocido: " + e.tipo);
}

/* ---------- pasada ---------- */
async function pasada(company: string | null) {
  const { data: prog, error: pe } = await db.rpc("edu_programar_recordatorios");
  if (pe) throw new Error(pe.message);
  let q = db.from("edu_envios").select("*").eq("estado", "pendiente").lt("intentos", MAX_INTENTOS).order("created_at").limit(LOTE);
  if (company) q = q.eq("company_id", company);
  const { data: cola, error } = await q;
  if (error) throw new Error(error.message);
  if (!cola?.length) return { programados: prog || 0, enviados: 0, errores: 0, omitidos: 0 };

  const sesIds = new Set<string>(), convIds = new Set<string>(), insIds = new Set<string>();
  cola.forEach((e: any) => { if (e.sesion_id) sesIds.add(e.sesion_id); if (e.convocatoria_id) convIds.add(e.convocatoria_id); if (e.inscripcion_id) insIds.add(e.inscripcion_id); });
  const { data: convs } = convIds.size ? await db.from("edu_convocatorias").select("*").in("id", [...convIds]) : { data: [] as any[] };
  (convs || []).forEach((c: any) => (c.sesion_ids || []).forEach((id: string) => sesIds.add(id)));
  const [{ data: ses }, { data: ins }, { data: recs }] = await Promise.all([
    sesIds.size ? db.from("edu_sesiones").select("*").in("id", [...sesIds]) : Promise.resolve({ data: [] as any[] }),
    insIds.size ? db.from("edu_inscripciones").select("*").in("id", [...insIds]) : Promise.resolve({ data: [] as any[] }),
    db.from("edu_recursos").select("id,tipo,nombre,apellidos,empresa"),
  ]);
  const S = Object.fromEntries((ses || []).map((x: any) => [x.id, x]));
  const I = Object.fromEntries((ins || []).map((x: any) => [x.id, x]));
  const C = Object.fromEntries((convs || []).map((x: any) => [x.id, x]));
  const R = Object.fromEntries((recs || []).map((x: any) => [x.id, x]));
  // región (Península / Canarias) del salón de cada inscrito, para darle su hora
  const locIds = [...new Set((ins || []).map((x: any) => x.local_id).filter(Boolean))];
  const { data: locs } = locIds.length ? await db.from("locales").select("id,zona,provincia").in("id", locIds) : { data: [] as any[] };
  const REG = Object.fromEntries((locs || []).map((l: any) => [l.id, /canarias/i.test(l.zona || "") || /palmas|tenerife/i.test(l.provincia || "") ? "canarias" : "peninsula"]));
  // plazas libres de las formaciones de las convocatorias
  const libres: Record<string, number> = {};
  const idsConv = [...new Set((convs || []).flatMap((c: any) => c.sesion_ids || []))];
  if (idsConv.length) {
    const { data: ocup } = await db.from("edu_inscripciones").select("sesion_id").in("sesion_id", idsConv).eq("estado", "inscrito");
    const n: Record<string, number> = {}; (ocup || []).forEach((o: any) => { n[o.sesion_id] = (n[o.sesion_id] || 0) + 1; });
    idsConv.forEach((id) => { libres[id] = Math.max(0, (S[id]?.plazas_max || 0) - (n[id] || 0)); });
  }

  let enviados = 0, errores = 0, omitidos = 0;
  for (const e of cola as any[]) {
    const s = e.sesion_id ? S[e.sesion_id] : null, i = e.inscripcion_id ? I[e.inscripcion_id] : null, c = e.convocatoria_id ? C[e.convocatoria_id] : null;
    // ya no hace falta: baja, formación cancelada o pasada (salvo el propio aviso de cancelación)
    let omitir = "";
    if (e.inscripcion_id && (!i || (i.estado === "cancelado" && e.tipo !== "cancelacion"))) omitir = "la persona ya no está inscrita";
    else if (s && s.estado === "cancelada" && e.tipo !== "cancelacion") omitir = "formación cancelada";
    else if (s && e.tipo !== "cancelacion" && s.fin < new Date().toISOString().slice(0, 10)) omitir = "formación ya realizada";
    if (omitir) { await db.from("edu_envios").update({ estado: "omitido", error: omitir }).eq("id", e.id); omitidos++; continue; }
    try {
      const ses2 = c ? (c.sesion_ids || []).map((id: string) => S[id]).filter((x: any) => x && x.estado === "abierta").sort((a: any, b: any) => a.inicio.localeCompare(b.inicio)) : [];
      if (c && !ses2.length) { await db.from("edu_envios").update({ estado: "omitido", error: "sin formaciones abiertas" }).eq("id", e.id); omitidos++; continue; }
      const m = componer(e, { s, ses: ses2, conv: c, ins: i, rec: R, region: i?.local_id ? REG[i.local_id] : null, libres });
      await enviarCorreo({ para: e.para, asunto: m.asunto, texto: m.texto, nombre: "Formación Provalliance", desde: correoSistema() ? null : e.desde });
      await db.from("edu_envios").update({ estado: "enviado", enviado_at: new Date().toISOString(), error: null, intentos: e.intentos + 1 }).eq("id", e.id);
      enviados++;
    } catch (err) {
      const msg = String((err as Error)?.message || err).slice(0, 300);
      await db.from("edu_envios").update({ estado: e.intentos + 1 >= MAX_INTENTOS ? "error" : "pendiente", error: msg, intentos: e.intentos + 1 }).eq("id", e.id);
      errores++;
    }
  }
  return { programados: prog || 0, enviados, errores, omitidos };
}

async function cronValido(dado: string): Promise<boolean> {
  if (dado.length < 20) return false;
  const sec = env("EDU_CRON_SECRET") || (await db.from("edu_ajustes").select("valor").eq("clave", "cron_secret").maybeSingle()).data?.valor;
  return !!sec && sec === dado;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json().catch(() => ({}));
    const op = String(b.op || "");
    if (op === "tick") {
      if (!(await cronValido(req.headers.get("x-cron-secret") || ""))) return json({ error: "No autorizado" }, 401);
      return json(await pasada(null));
    }
    const u = await usuarioDePeticion(req);
    if (!u || u === "no_miembro") return json({ error: "Inicia sesión de nuevo" }, 401);
    if (op === "enviar") {
      // solo el equipo de Formación (misma regla que la base de datos: edu_rol)
      const cli = (await import("npm:@supabase/supabase-js@2")).createClient(env("SUPABASE_URL")!, env("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: "Bearer " + u.token } }, auth: { persistSession: false } });
      const { data: rol } = await cli.rpc("edu_rol");
      if (rol !== "formacion") return json({ error: "Solo el equipo de Formación" }, 403);
      return json(await pasada(u.companyId));
    }
    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
