// Synqalia · función google-places (20/12/2026): nota de Google de TODOS los salones, aunque la ficha no esté conectada.
//
// Para los salones sin ficha conectada (función google-resenas), busca su ficha en Google con la Places API y lee cada
// semana (propios) o mes (franquicias) la nota, el número de reseñas y 5 reseñas destacadas (lo que ve cualquiera en Google Maps).
// Normas de Google Maps Platform: el place_id se guarda sin límite; la nota y las reseñas, como mucho 30 días.
// Si el salón tiene ficha conectada, manda la conectada (aquí no se vuelve a leer).
//
// Rutas (POST /google-places { op, ... }):
//   tick          con cabecera x-cron-secret → pasada en segundo plano (google_places_tick_llamar, cron 03:00-03:45 UTC)
//   estado        (admin) fichas encontradas por búsqueda, con candidatos de las dudosas
//   places_buscar (admin) busca la ficha de los salones abiertos que aún no la tienen
//   places_leer   (admin) lee ahora la nota de un lote
//   places_elegir (admin) elige la ficha correcta de un salón dudoso (o «no tiene ficha»)
//   places_manual (admin) busca a mano (texto o enlace de Google Maps) y deja los resultados para elegir
//   places_rebuscar (admin) vuelve a buscar un salón
//
// Portable: solo fetch y PostgreSQL. Secretos en variables de entorno: GOOGLE_PLACES_KEY (clave limitada a la Places API),
// GOOGLE_CRON_SECRET (opcional; si no, google_ajustes.cron_secret, el mismo que usa google-resenas).
import { clienteServicio, usuarioDePeticion } from "../_shared/auth.ts";
import { env } from "../_shared/env.ts";

const PLACES_KEY = env("GOOGLE_PLACES_KEY") ?? "";
const PLACES_DIAS = 7;         // salón propio: una lectura por semana
const PLACES_DIAS_FRANQ = 28;  // salón franquiciado: una lectura al mes (antes de que caduquen los 30 días; así el total queda en el cupo gratuito)
const PLACES_CACHE_DIAS = 30;  // máximo que Google deja guardar la nota y las reseñas de Places
const LOTE_BUSCAR = 25;        // salones que se buscan por pasada
const LOTE_PLACES = 40;        // fichas que se leen por pasada

const db = clienteServicio();
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const iso = () => new Date().toISOString();
const hoy = () => new Date().toISOString().slice(0, 10);
async function audit(companyId: string, accion: string, detalle: Record<string, unknown> = {}) {
  await db.from("audit_log").insert({ company_id: companyId, accion, detalle }).then(() => null, () => null);
}
// mismo normalizador que google-resenas
const norm = (s: unknown) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[!¡'".,·\-–()]/g, " ").replace(/\b(peluqueria|peluquerias|salon|centro comercial|cc|c c|s l|sl)\b/g, " ").replace(/\s+/g, " ").trim();
const MARCAS: [RegExp, string][] = [[/llongueras/, "ll"], [/jean louis david|jld/, "jld"], [/oh my cut|omc/, "omc"], [/franck provost|provost/, "provost"], [/nuevo look/, "nlk"]];
function tokens(s: string) {
  let t = norm(s);
  for (const [re, k] of MARCAS) t = t.replace(re, k);
  return new Set(t.split(" ").filter((w) => w.length > 1));
}

async function places(path: string, mask: string, body?: unknown) {
  if (!PLACES_KEY) throw new Error("Falta configurar GOOGLE_PLACES_KEY (clave de la Places API) en el servidor");
  const init: RequestInit = {
    method: body ? "POST" : "GET",
    headers: { "X-Goog-Api-Key": PLACES_KEY, "X-Goog-FieldMask": mask, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  };
  let r = await fetch(`https://places.googleapis.com/v1/${path}`, init);
  for (let k = 0; k < 3 && (r.status === 429 || r.status >= 500); k++) {
    await new Promise((res) => setTimeout(res, 1000 * (k + 1)));
    r = await fetch(`https://places.googleapis.com/v1/${path}`, init);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e: any = new Error(`Google Places ${r.status}: ${j?.error?.message || r.statusText}`); e.status = r.status; throw e; }
  return j;
}
// prefijos de marca que llevan los nombres de los locales («LL Goya», «OMC! Ayala»…)
const PREFIJOS = /^(ll|llas|jld|omc!?|loida|nl|nlk|tbc|fp|jl)\s+/i;
function marcaTokens(marca: string) {
  return norm(marca).split(" ").filter((w) => w.length > 2 && !["the", "company", "hair", "and"].includes(w));
}
function consulta(l: any) {
  const nombre = String(l.nombre || "").replace(PREFIJOS, "").replace(/\s+-\s+/g, " ");
  return [l.marca, nombre, l.centro_comercial, l.direccion, l.cp, l.ciudad || l.provincia].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}
// Elige la ficha de Google del salón entre los resultados de la búsqueda. Solo «casada» si hay un candidato claro:
// el nombre en Google lleva la marca y la dirección está en su código postal o su ciudad.
function elegir(l: any, res: any[]) {
  const mt = marcaTokens(l.marca || "");
  const cp = String(l.cp || "").trim();
  const ciudad = norm(l.ciudad || l.provincia || "");
  const nt = tokens(String(l.nombre || "").replace(PREFIJOS, ""));
  const cands = res.map((p) => {
    const nom = norm(p.displayName?.text || "");
    const dir = norm(p.formattedAddress || "");
    const marca = mt.length ? mt.some((w) => nom.includes(w)) : true;
    const lugar = (cp && dir.includes(cp)) || (!!ciudad && dir.includes(ciudad));
    const a = tokens((p.displayName?.text || "") + " " + (p.formattedAddress || ""));
    let s = 0; nt.forEach((w) => { if (a.has(w)) s++; });
    return { p, marca, lugar, s: nt.size ? s / nt.size : 0 };
  });
  const buenos = cands.filter((c) => c.marca && c.lugar).sort((a, b) => b.s - a.s);
  const candidatos = cands.slice(0, 5).map((c) => ({ place_id: c.p.id, nombre: c.p.displayName?.text || "", direccion: c.p.formattedAddress || "", maps_uri: c.p.googleMapsUri || null }));
  if (buenos.length === 1 || (buenos.length > 1 && buenos[0].s > buenos[1].s)) return { place: buenos[0].p, candidatos };
  return { place: null, candidatos };
}
async function buscarPlaces(companyId: string, limite = LOTE_BUSCAR) {
  const [{ data: locs }, { data: ya }] = await Promise.all([
    db.from("locales").select("id,nombre,marca,direccion,centro_comercial,cp,ciudad,provincia").eq("company_id", companyId).eq("estado", "explotacion").limit(5000),
    db.from("google_fichas").select("local_id,origen").eq("company_id", companyId).not("local_id", "is", null),
  ]);
  const tiene = new Set((ya || []).map((f: any) => f.local_id));
  const pend = (locs || []).filter((l: any) => !tiene.has(l.id));
  const out = { buscados: 0, casados: 0, dudosos: 0, sin_resultado: 0, restantes: Math.max(0, pend.length - limite) };
  for (const l of pend.slice(0, limite)) {
    let fila: any = { company_id: companyId, origen: "places", local_id: l.id, buscada_at: iso(), updated_at: iso() };
    try {
      const j = await places("places:searchText", "places.id,places.displayName,places.formattedAddress,places.googleMapsUri",
        { textQuery: consulta(l), languageCode: "es", regionCode: "ES", pageSize: 5 });
      const res = j.places || [];
      const { place, candidatos } = elegir(l, res);
      if (place) {
        fila = { ...fila, place_id: place.id, titulo: place.displayName?.text || null, direccion: place.formattedAddress || null, maps_uri: place.googleMapsUri || null, busqueda: "casada", casado: "auto", candidatos };
        out.casados++;
      } else {
        fila = { ...fila, busqueda: res.length ? "dudosa" : "sin_resultado", candidatos };
        res.length ? out.dudosos++ : out.sin_resultado++;
      }
    } catch (e) {
      const m = String((e as Error).message || e);
      if (/GOOGLE_PLACES_KEY|Places 40[03]/.test(m)) throw e; // sin clave o clave no válida: no seguir
      fila = { ...fila, busqueda: "sin_resultado", last_error: m.slice(0, 300) };
      out.sin_resultado++;
    }
    const { error } = await db.from("google_fichas").insert(fila);
    if (error && error.code !== "23505") throw new Error(error.message); // 23505: otra pasada ya lo buscó a la vez
    out.buscados++;
  }
  return out;
}
// lee de Google la nota, el nº de reseñas y 5 reseñas destacadas de una ficha y lo guarda
async function leerUna(companyId: string, f: { id: number; local_id: number; place_id: string; titulo?: string | null }) {
  const p = await places(`places/${encodeURIComponent(f.place_id)}?languageCode=es`, "id,displayName,formattedAddress,googleMapsUri,rating,userRatingCount,reviews");
  const resenas = (p.reviews || []).slice(0, 5).map((r: any) => ({
    estrellas: r.rating ?? null, texto: r.originalText?.text || r.text?.text || null, autor: r.authorAttribution?.displayName || null,
    autor_uri: r.authorAttribution?.uri || null, fecha: r.publishTime || null, hace: r.relativePublishTimeDescription || null, uri: r.googleMapsUri || null,
  }));
  const nota = p.rating ?? null, total = p.userRatingCount ?? null;
  await db.from("google_fichas").update({ titulo: p.displayName?.text || f.titulo || null, direccion: p.formattedAddress || null, maps_uri: p.googleMapsUri || null,
    nota, total, resenas_places: resenas, leida_at: iso(), last_error: null, updated_at: iso() }).eq("id", f.id);
  if (nota != null) await db.from("google_nota_dia").upsert({ company_id: companyId, ficha_id: f.id, local_id: f.local_id, dia: hoy(), nota, total }, { onConflict: "ficha_id,dia" });
  return { titulo: p.displayName?.text || null, nota, total };
}

// Búsqueda a mano: un texto («The Barber Company Las Arenas») o un enlace de Google Maps (también los cortos maps.app.goo.gl).
// Del enlace se saca el nombre y las coordenadas y se busca alrededor de ese punto.
async function buscarManual(texto: string) {
  let t = String(texto || "").trim().slice(0, 2000);
  if (!t) throw new Error("Escribe el nombre del salón o pega el enlace de Google Maps");
  let consulta = t, cerca: { latitude: number; longitude: number } | null = null, pid: string | null = null;
  if (/^https?:\/\//i.test(t)) {
    let url = t;
    // enlaces cortos: seguir las redirecciones (solo dominios de Google)
    for (let i = 0; i < 4 && /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl)\//i.test(url); i++) {
      const r = await fetch(url, { redirect: "manual" });
      const loc = r.headers.get("location");
      if (!loc) break;
      url = new URL(loc, url).toString();
    }
    let host = "";
    try { host = new URL(url).hostname; } catch { throw new Error("El enlace no es válido"); }
    if (!/(^|\.)google\.[a-z.]+$|(^|\.)goo\.gl$/i.test(host)) throw new Error("Pega un enlace de Google Maps");
    const u = decodeURIComponent(url);
    pid = (u.match(/[?&]query_place_id=([A-Za-z0-9_-]{10,})/) || u.match(/place_id:([A-Za-z0-9_-]{10,})/) || [])[1] || null;
    const nombre = (u.match(/\/maps\/place\/([^/@?]+)/) || [])[1];
    const at = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/); // !3d!4d = el punto exacto de la ficha
    if (at) cerca = { latitude: Number(at[1]), longitude: Number(at[2]) };
    consulta = nombre ? nombre.replace(/\+/g, " ") : (new URL(url).searchParams.get("q") || "");
    if (!pid && !consulta) throw new Error("No he podido leer ese enlace. Prueba a escribir el nombre del salón y la ciudad.");
  }
  const mask = "places.id,places.displayName,places.formattedAddress,places.googleMapsUri";
  let res: any[] = [];
  if (pid) {
    const p = await places(`places/${encodeURIComponent(pid)}?languageCode=es`, "id,displayName,formattedAddress,googleMapsUri");
    res = [p];
  } else {
    const body: any = { textQuery: consulta, languageCode: "es", regionCode: "ES", pageSize: 5 };
    if (cerca) body.locationBias = { circle: { center: cerca, radius: 300 } };
    res = (await places("places:searchText", mask, body)).places || [];
  }
  return { porEnlace: !!(pid || cerca), candidatos: res.slice(0, 5).map((p: any) => ({ place_id: p.id, nombre: p.displayName?.text || "", direccion: p.formattedAddress || "", maps_uri: p.googleMapsUri || null })) };
}

async function leerPlaces(companyId: string, limite = LOTE_PLACES, todas = false) {
  // limpieza: lo de Places con más de 30 días no se guarda
  const corte = new Date(Date.now() - PLACES_CACHE_DIAS * 864e5);
  const { data: viejas } = await db.from("google_fichas").select("id").eq("company_id", companyId).eq("origen", "places");
  const vids = (viejas || []).map((f: any) => f.id);
  for (let i = 0; i < vids.length; i += 300) await db.from("google_nota_dia").delete().in("ficha_id", vids.slice(i, i + 300)).lt("dia", corte.toISOString().slice(0, 10));
  await db.from("google_fichas").update({ nota: null, total: null, resenas_places: null }).eq("company_id", companyId).eq("origen", "places").lt("leida_at", corte.toISOString());

  const limiteFecha = new Date(Date.now() - (todas ? 0 : PLACES_DIAS * 864e5)).toISOString();
  const { data: fichas } = await db.from("google_fichas").select("id,local_id,place_id,titulo,leida_at").eq("company_id", companyId).eq("origen", "places")
    .not("place_id", "is", null).or(`leida_at.is.null,leida_at.lt.${limiteFecha}`).order("leida_at", { ascending: true, nullsFirst: true }).limit(2000);
  // franquiciados: solo una vez al mes
  const ids = [...new Set((fichas || []).map((f: any) => f.local_id))];
  const { data: ls } = ids.length ? await db.from("locales").select("id,propio").in("id", ids) : { data: [] as any[] };
  const propio = new Map((ls || []).map((l: any) => [l.id, !!l.propio]));
  const mesAtras = Date.now() - PLACES_DIAS_FRANQ * 864e5;
  const toca = (fichas || []).filter((f: any) => todas || propio.get(f.local_id) || !f.leida_at || Date.parse(f.leida_at) < mesAtras).slice(0, limite);
  // si el salón ya tiene su ficha conectada, manda la conectada
  const { data: gbp } = await db.from("google_fichas").select("local_id").eq("company_id", companyId).eq("origen", "gbp").not("local_id", "is", null);
  const conectados = new Set((gbp || []).map((f: any) => f.local_id));
  const out = { leidas: 0, errores: [] as string[] };
  for (const f of toca) {
    if (conectados.has(f.local_id)) continue;
    try {
      await leerUna(companyId, f);
      out.leidas++;
    } catch (e) {
      const m = String((e as Error).message || e).slice(0, 300);
      if (/GOOGLE_PLACES_KEY|Places 40[03]/.test(m) && !/NOT_FOUND|404/.test(m)) throw e;
      out.errores.push(`${f.titulo}: ${m}`);
      await db.from("google_fichas").update({ last_error: m, leida_at: iso() }).eq("id", f.id);
    }
  }
  return out;
}
async function pasadaPlaces(companyId: string | null) {
  if (!PLACES_KEY) return { omitido: "sin GOOGLE_PLACES_KEY" };
  let cos: string[] = [];
  if (companyId) cos = [companyId];
  else {
    const { data } = await db.from("locales").select("company_id").eq("estado", "explotacion").limit(5000);
    cos = [...new Set((data || []).map((x: any) => String(x.company_id)))];
  }
  const out: any[] = [];
  for (const co of cos) {
    try { out.push({ co, buscar: await buscarPlaces(co), leer: await leerPlaces(co) }); }
    catch (e) { out.push({ co, error: String((e as Error).message || e) }); }
  }
  return out;
}

async function cronValido(dado: string): Promise<boolean> {
  if (dado.length < 20) return false;
  const sec = env("GOOGLE_CRON_SECRET") || (await db.from("google_ajustes").select("valor").eq("clave", "cron_secret").maybeSingle()).data?.valor;
  return !!sec && sec === dado;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json().catch(() => ({}));
    const op = String(b.op || "");
    if (op === "tick") {
      if (!(await cronValido(req.headers.get("x-cron-secret") || ""))) return json({ error: "No autorizado" }, 401);
      return json(await pasadaPlaces(null));
    }
    const u = await usuarioDePeticion(req);
    if (!u || u === "no_miembro") return json({ error: "Inicia sesión de nuevo" }, 401);
    if (u.rol !== "admin") return json({ error: "Solo un administrador puede gestionar las fichas de Google" }, 403);
    const co = u.companyId;
    if (op === "estado") {
      const { data: pl } = await db.from("google_fichas").select("id,local_id,titulo,direccion,maps_uri,busqueda,casado,verificado,candidatos,nota,total,leida_at,last_error")
        .eq("company_id", co).eq("origen", "places").limit(5000);
      return json({ places_configurado: !!PLACES_KEY, places: pl || [] });
    }
    if (op === "places_buscar") {
      const r = await buscarPlaces(co, Math.min(60, Number(b.lote) || LOTE_BUSCAR));
      await audit(co, "google_places_buscar", { por: u.email, r });
      return json(r);
    }
    if (op === "places_leer") return json(await leerPlaces(co, Math.min(80, Number(b.lote) || LOTE_PLACES), !!b.todas));
    if (op === "places_elegir") {
      const { data: f } = await db.from("google_fichas").select("id,local_id,candidatos").eq("company_id", co).eq("origen", "places").eq("id", Number(b.id)).maybeSingle();
      if (!f) return json({ error: "Ficha no encontrada" }, 404);
      const pid = String(b.place_id || "").trim();
      if (pid && !/^[A-Za-z0-9_-]{10,}$/.test(pid)) return json({ error: "Identificador de Google no válido" }, 400);
      const c = (f.candidatos || []).find((x: any) => x.place_id === pid);
      await db.from("google_fichas").update(pid
        ? { place_id: pid, titulo: c?.nombre || null, direccion: c?.direccion || null, maps_uri: c?.maps_uri || null, busqueda: "casada", casado: "manual", verificado: true, leida_at: null, nota: null, total: null, resenas_places: null, last_error: null, updated_at: iso() }
        : { place_id: null, busqueda: "descartada", casado: null, verificado: true, nota: null, total: null, resenas_places: null, updated_at: iso() }).eq("id", f.id);
      if (!pid) await db.from("google_nota_dia").delete().eq("ficha_id", f.id);
      await audit(co, "google_places_elegir", { por: u.email, ficha: f.id, local: f.local_id, place_id: pid || null });
      // se lee en el momento, sin esperar a la pasada de la noche
      let leida: any = null;
      if (pid) { try { leida = await leerUna(co, { id: f.id, local_id: f.local_id, place_id: pid, titulo: c?.nombre }); } catch (e) { leida = { error: String((e as Error).message || e) }; } }
      return json({ ok: true, leida });
    }
    if (op === "places_manual") {
      const { data: f } = await db.from("google_fichas").select("id,local_id").eq("company_id", co).eq("origen", "places").eq("id", Number(b.id)).maybeSingle();
      if (!f) return json({ error: "Ficha no encontrada" }, 404);
      const r = await buscarManual(String(b.texto || ""));
      if (!r.candidatos.length) return json({ error: "Google no ha encontrado nada con eso. Prueba con otro nombre o con el enlace de la ficha." }, 404);
      await db.from("google_fichas").update({ candidatos: r.candidatos, busqueda: "dudosa", updated_at: iso() }).eq("id", f.id);
      await audit(co, "google_places_manual", { por: u.email, ficha: f.id, local: f.local_id });
      return json(r);
    }
    if (op === "places_rebuscar") {
      const { error } = await db.from("google_fichas").delete().eq("company_id", co).eq("origen", "places").eq("local_id", Number(b.local_id));
      if (error) return json({ error: error.message }, 400);
      await audit(co, "google_places_rebuscar", { por: u.email, local: Number(b.local_id) });
      return json(await buscarPlaces(co, 1));
    }
    return json({ error: "Operación no válida" }, 400);
  } catch (e) {
    console.error("google-places", e);
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
