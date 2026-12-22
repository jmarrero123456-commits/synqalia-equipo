// Synqalia · función google-places (20/12/2026): nota de Google de TODOS los salones, aunque la ficha no esté conectada.
//
// Para los salones sin ficha conectada (función google-resenas), busca su ficha en Google con la Places API y lee cada
// semana (propios) o mes (franquicias) la nota, el número de reseñas y 5 reseñas destacadas (lo que ve cualquiera en Google Maps).
// Normas de Google Maps Platform: el place_id se guarda sin límite; la nota y las reseñas, como mucho 30 días.
// Si el salón tiene ficha conectada, manda la conectada (aquí no se vuelve a leer).
//
// Rutas (POST /google-places { op, ... }):
//   tick          con cabecera x-cron-secret → pasada en segundo plano (google_places_tick_llamar, cron 03:00-03:45 UTC)
//                 (con solo:"posiciones", lee solo la posición de los salones para el mapa de Locations)
//   estado        (admin) fichas encontradas por búsqueda, con candidatos de las dudosas
//   places_buscar (admin) busca la ficha de los salones abiertos que aún no la tienen
//   places_leer   (admin) lee ahora la nota de un lote
//   places_elegir (admin) elige la ficha correcta de un salón dudoso (o «no tiene ficha»)
//   places_manual (admin) busca a mano (texto o enlace de Google Maps) y deja los resultados para elegir
//   places_rebuscar (admin) vuelve a buscar un salón
//   enlazar_buscar (admin o AM del salón) { local_id, texto }   busca a mano (enlace de Google Maps o nombre) para un salón
//   enlazar        (admin o AM del salón) { local_id, place_id }  enlaza esa ficha al salón y la lee al momento.
//                  El AM solo si el salón aún no tiene ficha enlazada; corregir una ya enlazada es del administrador (Jaime 22/12).
//   informe       (admin o AM del salón) datos del informe para el franquiciado; informe_anotar lo apunta en el historial
//   cerrados      (admin) franquicias cerradas: busca su ficha y mira si Google la tiene abierta (también en el tick)
//   competencia   (admin) lee ahora las peluquerías más cercanas de un lote de salones (o de uno: local_id)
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
    // share.google (botón «Compartir» de la búsqueda de Google, 22/12/2026) también redirige a una búsqueda con ?q=nombre
    for (let i = 0; i < 5 && /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl|share\.google|(www\.)?google\.[a-z.]+\/share\.google)(\/|\?|$)/i.test(url); i++) {
      const r = await fetch(url, { redirect: "manual" });
      const loc = r.headers.get("location");
      if (!loc) break;
      url = new URL(loc, url).toString();
    }
    let host = "";
    try { host = new URL(url).hostname; } catch { throw new Error("El enlace no es válido"); }
    if (!/(^|\.)google\.[a-z.]+$|(^|\.)goo\.gl$|^share\.google$/i.test(host)) throw new Error("Pega un enlace de Google Maps");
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

/* ---------- competencia cercana (22/12/2026): las peluquerías más cercanas a cada salón, una vez al mes ----------
   Normas de Google Maps Platform: el place_id se guarda sin límite; nombre, nota y reseñas de la competencia, como
   mucho 30 días (se borran solas). Lo que se guarda por mes es solo nuestro cálculo: puesto y medias de la zona. */
const COMP_RADIO = 1500;      // metros
const COMP_N = 5;             // competidores que se guardan por salón
const LOTE_COMP = 20;         // salones por pasada
const rad = (x: number) => x * Math.PI / 180;
function metros(a: any, b: any) {
  const R = 6371000, dLa = rad(b.latitude - a.latitude), dLo = rad(b.longitude - a.longitude);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLo / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}
async function competencia(companyId: string, limite = LOTE_COMP, localId?: number) {
  if (!PLACES_KEY) throw new Error("Falta configurar GOOGLE_PLACES_KEY (clave de la Places API) en el servidor");
  const mes = hoy().slice(0, 8) + "01";
  await db.from("google_competencia").delete().eq("company_id", companyId).lt("leida_at", new Date(Date.now() - PLACES_CACHE_DIAS * 864e5).toISOString());
  const { data: fic } = await db.from("google_fichas").select("local_id,place_id,origen,nota,total").eq("company_id", companyId).not("place_id", "is", null).not("local_id", "is", null).limit(5000);
  const nuestros = new Set((fic || []).map((f: any) => f.place_id));
  const porLocal = new Map<number, any>();
  for (const f of fic || []) if (!porLocal.has(f.local_id) || f.origen === "gbp") porLocal.set(f.local_id, f);
  const { data: abiertos } = await db.from("locales").select("id").eq("company_id", companyId).eq("estado", "explotacion").limit(5000);
  const { data: hechos } = await db.from("google_competencia_mes").select("local_id").eq("company_id", companyId).eq("mes", mes).limit(5000);
  const ya = new Set((hechos || []).map((h: any) => h.local_id));
  const cola = (abiertos || []).map((l: any) => l.id).filter((id: number) => porLocal.has(id) && (localId ? id === localId : !ya.has(id))).slice(0, limite);
  const out = { leidos: 0, errores: [] as string[] };
  for (const lid of cola) {
    const f = porLocal.get(lid);
    try {
      const yo = await places(`places/${f.place_id}`, "location,rating,userRatingCount");
      if (!yo.location) throw new Error("Google no da la ubicación de la ficha");
      const r = await places("places:searchNearby", "places.id,places.displayName,places.rating,places.userRatingCount,places.location,places.googleMapsUri,places.businessStatus", {
        includedTypes: ["hair_salon", "barber_shop"], maxResultCount: 20, rankPreference: "DISTANCE", languageCode: "es",
        locationRestriction: { circle: { center: yo.location, radius: COMP_RADIO } },
      });
      const comp = (r.places || []).filter((p: any) => !nuestros.has(p.id) && p.businessStatus !== "CLOSED_PERMANENTLY" && p.userRatingCount > 0)
        .map((p: any) => ({ company_id: companyId, local_id: lid, place_id: p.id, nombre: String(p.displayName?.text || "").slice(0, 120), nota: p.rating ?? null, total: p.userRatingCount ?? 0,
          distancia_m: metros(yo.location, p.location), maps_uri: p.googleMapsUri || null, leida_at: iso() }))
        .sort((a: any, b: any) => a.distancia_m - b.distancia_m).slice(0, COMP_N);
      await db.from("google_competencia").delete().eq("company_id", companyId).eq("local_id", lid);
      if (comp.length) { const { error } = await db.from("google_competencia").insert(comp); if (error) throw error; }
      const nota = yo.rating ?? f.nota ?? null, total = yo.userRatingCount ?? f.total ?? null;
      const med = (k: string) => comp.length ? comp.reduce((s: number, c: any) => s + (c[k] || 0), 0) / comp.length : null;
      const puesto = nota == null ? null : 1 + comp.filter((c: any) => (c.nota || 0) > nota).length;
      await db.from("google_competencia_mes").upsert({ company_id: companyId, local_id: lid, mes, nota, total, n: comp.length,
        nota_zona: med("nota") == null ? null : Math.round(med("nota")! * 100) / 100, total_zona: med("total") == null ? null : Math.round(med("total")!), puesto, leida_at: iso() });
      out.leidos++;
    } catch (e) {
      const m = String((e as Error).message || e); out.errores.push(`${lid}: ${m}`);
      if (/GOOGLE_PLACES_KEY|Places 40[03]/.test(m)) break;
    }
  }
  return out;
}
/* ---------- posición de los salones para el mapa de Locations (22/12/2026) ----------
   Normas de Google Maps Platform: latitud y longitud, como mucho 30 días guardadas. Se releen a los 25 y se borran las que
   caducan o las de una ficha que ya no es la del salón. La puesta a mano (origen 'manual') no se toca nunca. */
const POS_DIAS = 25;
const LOTE_POS = 120;
async function posiciones(companyId: string, limite = LOTE_POS, localId?: number) {
  await db.from("local_posicion").delete().eq("company_id", companyId).eq("origen", "google").lt("leida_at", new Date(Date.now() - 29 * 864e5).toISOString());
  const [{ data: locs, error: e1 }, { data: fic, error: e2 }, { data: pos, error: e3 }] = await Promise.all([
    db.from("locales").select("id").eq("company_id", companyId).eq("estado", "explotacion").limit(5000),
    db.from("google_fichas").select("local_id,place_id,origen").eq("company_id", companyId).not("place_id", "is", null).not("local_id", "is", null).limit(5000),
    db.from("local_posicion").select("local_id,place_id,leida_at").eq("company_id", companyId).eq("origen", "google").limit(5000),
  ]);
  if (e1 || e2 || e3) throw new Error((e1 || e2 || e3)!.message);
  const abiertos = new Set((locs || []).map((l: any) => l.id)), ficha = new Map<number, any>();
  for (const f of fic || []) if (abiertos.has(f.local_id) && (!ficha.has(f.local_id) || f.origen === "gbp")) ficha.set(f.local_id, f);
  const ya = new Map((pos || []).map((p: any) => [p.local_id, p]));
  const sobran = (pos || []).filter((p: any) => ficha.get(p.local_id)?.place_id !== p.place_id).map((p: any) => p.local_id);
  if (sobran.length) await db.from("local_posicion").delete().eq("company_id", companyId).eq("origen", "google").in("local_id", sobran);
  const corte = Date.now() - POS_DIAS * 864e5;
  const cola = [...ficha.values()].filter((f) => { if (localId && f.local_id !== localId) return false; const p: any = ya.get(f.local_id); return !p || p.place_id !== f.place_id || Date.parse(p.leida_at) < corte; }).slice(0, limite);
  const out = { leidas: 0, errores: [] as string[] };
  for (let i = 0; i < cola.length; i += 8) {
    await Promise.all(cola.slice(i, i + 8).map(async (f) => {
      try {
        const p = await places(`places/${encodeURIComponent(f.place_id)}`, "location");
        if (!p.location) throw new Error("Google no da la ubicación de la ficha");
        const { error } = await db.from("local_posicion").upsert({ company_id: companyId, local_id: f.local_id, origen: "google", lat: p.location.latitude, lng: p.location.longitude, place_id: f.place_id, leida_at: iso() }, { onConflict: "local_id,origen" });
        if (error) throw new Error(error.message);
        out.leidas++;
      } catch (e) { out.errores.push(`${f.local_id}: ${String((e as Error).message || e).slice(0, 200)}`); }
    }));
  }
  return out;
}
/* ---------- franquicias cerradas con la ficha abierta (Jaime 22/12/2026) ----------
   Salón de franquicia cerrado en Synqalia: se busca su ficha (si al cerrarlo no se guardó) y una vez al mes se mira si
   Google la tiene abierta. Abierta = el ex franquiciado incumple el acuerdo: aviso a los administradores y alarma en el
   Resumen de Franquicias de su área manager. Solo el place_id se guarda sin límite; el resto, como mucho 30 días. */
const LOTE_CERR = 25;
async function cerrados(companyId: string, limite = LOTE_CERR) {
  if (!PLACES_KEY) return { omitido: "sin GOOGLE_PLACES_KEY" };
  const out = { buscados: 0, casados: 0, dudosos: 0, comprobados: 0, abiertas: 0, avisos: 0, errores: [] as string[] };
  const hace = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
  // contenido de Google de más de 30 días: fuera
  await db.from("google_cerrados").update({ titulo: null, direccion: null, candidatos: null, leida_at: null }).eq("company_id", companyId).lt("leida_at", hace(PLACES_CACHE_DIAS));
  // fichas de salones abiertos de la red: nunca son «la del salón cerrado» (p. ej. un traspaso en el mismo sitio)
  const { data: abiertas } = await db.from("google_fichas").select("place_id").eq("company_id", companyId).not("place_id", "is", null).not("local_id", "is", null);
  const nuestras = new Set((abiertas || []).map((f: any) => f.place_id));
  const { data: pend } = await db.from("google_cerrados").select("local_id").eq("company_id", companyId).eq("busqueda", "pendiente").is("resuelto", null).limit(limite);
  if ((pend || []).length) {
    const { data: locs } = await db.from("locales").select("id,nombre,marca,direccion,centro_comercial,cp,ciudad,provincia").eq("company_id", companyId).in("id", pend!.map((x: any) => x.local_id));
    for (const l of locs || []) {
      try {
        const j = await places("places:searchText", "places.id,places.displayName,places.formattedAddress,places.googleMapsUri,places.businessStatus",
          { textQuery: consulta(l), languageCode: "es", regionCode: "ES", pageSize: 5 });
        const res = (j.places || []).filter((x: any) => !nuestras.has(x.id));
        const { place, candidatos } = elegir(l, res);
        const est = new Map(res.map((x: any) => [x.id, x.businessStatus || null]));
        const cands = candidatos.map((c: any) => ({ ...c, estado: est.get(c.place_id) || null }));
        const fila: any = place
          ? { place_id: place.id, busqueda: "casada", titulo: place.displayName?.text || null, direccion: place.formattedAddress || null, estado_google: place.businessStatus || null, comprobado_at: iso(), leida_at: iso(), candidatos: cands }
          : { busqueda: res.length ? "dudosa" : "sin_resultado", candidatos: cands, leida_at: iso() };
        // dudosa sin ninguna candidata abierta: no hay nada que mover
        if (!place && !cands.some((c: any) => c.estado === "OPERATIONAL" || c.estado === "CLOSED_TEMPORARILY")) fila.busqueda = "sin_resultado";
        await db.from("google_cerrados").update({ ...fila, updated_at: iso() }).eq("company_id", companyId).eq("local_id", l.id);
        out.buscados++; if (place) out.casados++; else if (fila.busqueda === "dudosa") out.dudosos++;
      } catch (e) {
        const m = String((e as Error).message || e); out.errores.push(`${l.id}: ${m}`);
        if (/GOOGLE_PLACES_KEY|Places 40[03]/.test(m)) return out;
      }
    }
  }
  // comprobar el estado en Google una vez al mes (las recién buscadas ya traen el suyo); las descartadas («no es») no
  const { data: rev } = await db.from("google_cerrados").select("local_id,place_id,resuelto,resuelto_at")
    .eq("company_id", companyId).not("place_id", "is", null).or("resuelto.is.null,resuelto.eq.cerrada").or(`comprobado_at.is.null,comprobado_at.lt.${hace(28)}`).limit(limite * 2);
  for (const r of rev || []) {
    try {
      const p = await places(`places/${encodeURIComponent(r.place_id)}?languageCode=es`, "id,displayName,formattedAddress,businessStatus");
      const cambios: any = { estado_google: p.businessStatus || null, comprobado_at: iso(), titulo: p.displayName?.text || null, direccion: p.formattedAddress || null, leida_at: iso(), updated_at: iso() };
      const abierta = p.businessStatus === "OPERATIONAL" || p.businessStatus === "CLOSED_TEMPORARILY";
      // dijeron que ya estaba cerrada y una semana después Google la sigue teniendo abierta: vuelve a la alarma
      if (abierta && r.resuelto === "cerrada" && r.resuelto_at && r.resuelto_at < hace(7)) Object.assign(cambios, { resuelto: null, resuelto_por: null, resuelto_at: null, aviso_at: null });
      await db.from("google_cerrados").update(cambios).eq("company_id", companyId).eq("local_id", r.local_id);
      out.comprobados++; if (abierta) out.abiertas++;
    } catch (e) { out.errores.push(`${r.local_id}: ${String((e as Error).message || e)}`); }
  }
  // aviso a los administradores, una vez por salón
  const { data: av } = await db.from("google_cerrados").select("local_id").eq("company_id", companyId).is("resuelto", null).is("aviso_at", null).in("estado_google", ["OPERATIONAL", "CLOSED_TEMPORARILY"]).limit(200);
  for (const a of av || []) { const { error } = await db.rpc("google_cerrado_avisar", { p_company: companyId, p_local: a.local_id }); if (!error) out.avisos++; else out.errores.push(`aviso ${a.local_id}: ${error.message}`); }
  return out;
}

async function pasadaPlaces(companyId: string | null, soloPosiciones = false) {
  if (!PLACES_KEY) return { omitido: "sin GOOGLE_PLACES_KEY" };
  let cos: string[] = [];
  if (companyId) cos = [companyId];
  else {
    const { data } = await db.from("locales").select("company_id").eq("estado", "explotacion").limit(5000);
    cos = [...new Set((data || []).map((x: any) => String(x.company_id)))];
  }
  const out: any[] = [];
  for (const co of cos) {
    if (soloPosiciones) { try { out.push({ co, posiciones: await posiciones(co, 400) }); } catch (e) { out.push({ co, error: String((e as Error).message || e) }); } continue; }
    // la posición va aparte: un fallo aquí no para la lectura de notas
    await posiciones(co).catch((e) => console.error("posiciones", e));
    try { out.push({ co, buscar: await buscarPlaces(co), leer: await leerPlaces(co), competencia: await competencia(co) }); }
    catch (e) { out.push({ co, error: String((e as Error).message || e) }); }
    try { out.push({ co, cerrados: await cerrados(co) }); } catch (e) { out.push({ co, cerrados_error: String((e as Error).message || e) }); }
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
      return json(await pasadaPlaces(null, b.solo === "posiciones"));
    }
    const u = await usuarioDePeticion(req);
    if (!u || u === "no_miembro") return json({ error: "Inicia sesión de nuevo" }, 401);
    const co = u.companyId;
    if (op === "enlazar_buscar" || op === "enlazar") {
      const localId = Number(b.local_id);
      const { data: l } = await db.from("locales").select("id,estado,responsable_email").eq("company_id", co).eq("id", localId).maybeSingle();
      if (!l) return json({ error: "Salón no encontrado" }, 404);
      const { data: fs } = await db.from("google_fichas").select("id,origen,place_id,busqueda").eq("company_id", co).eq("local_id", localId);
      const enlazada = (fs || []).some((f: any) => f.origen === "gbp" || (f.place_id && f.busqueda === "casada"));
      if (u.rol !== "admin") {
        const { data: et } = await db.from("local_etapas").select("responsable_email").eq("local_id", localId).is("hasta", null);
        const mio = [l.responsable_email, ...(et || []).map((e: any) => e.responsable_email)].map((x) => String(x || "").toLowerCase()).includes(String(u.email).toLowerCase());
        if (!mio) return json({ error: "Solo puedes enlazar la ficha de tus salones" }, 403);
        if (enlazada) return json({ error: "Este salón ya tiene su ficha enlazada. Si está mal, pídeselo a un administrador." }, 403);
      }
      if (op === "enlazar_buscar") {
        const r = await buscarManual(String(b.texto || ""));
        if (!r.candidatos.length) return json({ error: "Google no ha encontrado nada con eso. Prueba con otro nombre o con el enlace de la ficha." }, 404);
        return json(r);
      }
      const pid = String(b.place_id || "").trim();
      if (!/^[A-Za-z0-9_-]{10,}$/.test(pid)) return json({ error: "Identificador de Google no válido" }, 400);
      const { data: otra } = await db.from("google_fichas").select("local_id").eq("company_id", co).eq("place_id", pid).neq("local_id", localId).limit(1);
      if ((otra || []).length) return json({ error: "Esa ficha de Google ya está enlazada a otro salón." }, 409);
      const p = await places(`places/${encodeURIComponent(pid)}?languageCode=es`, "id,displayName,formattedAddress,googleMapsUri");
      const datos = { place_id: p.id, titulo: p.displayName?.text || null, direccion: p.formattedAddress || null, maps_uri: p.googleMapsUri || null, busqueda: "casada", casado: "manual",
        verificado: true, leida_at: null, nota: null, total: null, resenas_places: null, last_error: null, updated_at: iso() };
      const pl = (fs || []).find((f: any) => f.origen === "places");
      let fid: number;
      if (pl) { await db.from("google_fichas").update(datos).eq("id", pl.id); fid = pl.id; }
      else {
        const { data: nf, error } = await db.from("google_fichas").insert({ company_id: co, origen: "places", local_id: localId, buscada_at: iso(), ...datos }).select("id").single();
        if (error) return json({ error: error.message }, 400);
        fid = nf.id;
      }
      await audit(co, "google_places_enlazar", { por: u.email, local: localId, place_id: p.id, antes: pl?.place_id || null });
      let leida: any = null;
      try { leida = await leerUna(co, { id: fid, local_id: localId, place_id: p.id, titulo: datos.titulo }); } catch (e) { leida = { error: String((e as Error).message || e) }; }
      await posiciones(co, 1, localId).catch(() => null);
      return json({ ok: true, leida });
    }
    /* Informe de la ficha para el franquiciado (22/12/2026): lo prepara un administrador o el área manager del salón.
       Si la competencia de este mes no está leída, se lee ahora solo para este salón. Devuelve lo que pinta el informe;
       el correo lo crea el navegador como borrador en el Outlook de quien lo pide (función correo-borrador). */
    if (op === "informe" || op === "informe_anotar") {
      const localId = Number(b.local_id);
      const { data: l } = await db.from("locales").select("id,nombre,marca,ciudad,dni,propio,responsable_email").eq("company_id", co).eq("id", localId).maybeSingle();
      if (!l) return json({ error: "Salón no encontrado" }, 404);
      if (u.rol !== "admin") {
        const { data: et } = await db.from("local_etapas").select("responsable_email").eq("local_id", localId).is("hasta", null);
        const mio = [l.responsable_email, ...(et || []).map((e: any) => e.responsable_email)].map((x) => String(x || "").toLowerCase()).includes(String(u.email).toLowerCase());
        if (!mio) return json({ error: "Solo puedes preparar el informe de tus salones" }, 403);
      }
      if (op === "informe_anotar") {
        const para = String(b.para || "").slice(0, 200), via = b.via === "outlook" ? "borrador en Outlook" : "correo descargado para Outlook";
        const { data: mb } = await db.from("members").select("name").eq("company_id", co).ilike("email", u.email).maybeSingle();
        const { error } = await db.from("local_visitas").insert({ company_id: co, local_id: localId, tipo: "conversacion", fecha: hoy(), autor_email: String(u.email).toLowerCase(),
          autor: mb?.name || u.email, tema: "Informe de la ficha de Google", estado: "cerrada",
          resumen: `Preparado el informe de la ficha de Google para el franquiciado (${via}${para ? ", para " + para : ""}), con la propuesta de gestionarla nosotros.` });
        if (error) return json({ error: error.message }, 400);
        await audit(co, "google_informe_franquiciado", { por: u.email, local: localId, via: b.via || null });
        return json({ ok: true });
      }
      const { data: fs } = await db.from("google_fichas").select("origen,place_id,busqueda,titulo,direccion,maps_uri,nota,total,resenas_places,leida_at").eq("company_id", co).eq("local_id", localId);
      const f = (fs || []).find((x: any) => x.origen === "gbp") || (fs || []).find((x: any) => x.place_id && x.busqueda === "casada");
      if (!f) return json({ error: "Este salón no tiene su ficha de Google enlazada. Enlázala primero en la pestaña Google." }, 400);
      const mes = hoy().slice(0, 8) + "01";
      let { data: cm } = await db.from("google_competencia_mes").select("*").eq("company_id", co).eq("local_id", localId).eq("mes", mes).maybeSingle();
      let avisoComp: string | null = null;
      if (!cm && PLACES_KEY) {
        try { await competencia(co, 1, localId); } catch (e) { avisoComp = String((e as Error).message || e); }
        cm = (await db.from("google_competencia_mes").select("*").eq("company_id", co).eq("local_id", localId).eq("mes", mes).maybeSingle()).data;
      }
      const { data: comp } = await db.from("google_competencia").select("nombre,nota,total,distancia_m").eq("company_id", co).eq("local_id", localId).order("distancia_m").limit(5);
      const { data: nd } = await db.from("google_nota_dia").select("dia,nota,total").eq("company_id", co).eq("local_id", localId).order("dia").limit(1000);
      const serie = (nd || []).filter((x: any) => x.nota != null);
      const hace = (dias: number) => { const lim = new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10); return [...serie].reverse().find((x: any) => x.dia <= lim) || null; };
      const { data: ac } = await db.from("acuerdos").select("franquiciado,created_at").eq("company_id", co).eq("local_id", localId).order("created_at", { ascending: false }).limit(10);
      const fr = (ac || []).map((a: any) => a.franquiciado || {}).find((x: any) => x.email) || {};
      const { data: rg } = await db.from("google_reglas").select("email_alta").eq("company_id", co).maybeSingle();
      const { data: gg } = await db.from("acuerdos").select("estado,datos").eq("company_id", co).eq("local_id", localId).eq("tipo", "gestion_google").neq("estado", "anulado").order("created_at", { ascending: false }).limit(1);
      return json({
        salon: { nombre: l.nombre, marca: l.marca, ciudad: l.ciudad, dni: l.dni },
        ficha: { titulo: f.titulo, direccion: f.direccion, maps_uri: f.maps_uri, nota: f.nota, total: f.total, leida_at: f.leida_at, gestionada: f.origen === "gbp",
          resenas: (Array.isArray(f.resenas_places) ? f.resenas_places : []).slice(0, 5) },
        evolucion: { hace90: hace(90), hace365: hace(365), desde: serie[0]?.dia || null },
        zona: cm ? { puesto: cm.puesto, n: cm.n, nota_zona: cm.nota_zona, total_zona: cm.total_zona } : null,
        competencia: comp || [], aviso_competencia: avisoComp,
        para: fr.email || "", contacto: fr.representante || "",
        email_alta: rg?.email_alta || "", cuota: gg?.[0]?.datos?.cuota_mes ?? null,
      });
    }
    if (u.rol !== "admin") return json({ error: "Solo un administrador puede gestionar las fichas de Google" }, 403);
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
    if (op === "cerrados") {
      const r = await cerrados(co, Math.min(60, Number(b.lote) || LOTE_CERR));
      await audit(co, "google_cerrados_revisar", { por: u.email, r });
      return json(r);
    }
    if (op === "competencia") {
      const r = await competencia(co, Math.min(40, Number(b.lote) || LOTE_COMP), b.local_id ? Number(b.local_id) : undefined);
      await audit(co, "google_competencia_leer", { por: u.email, r });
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
      await posiciones(co, 1, f.local_id).catch(() => null);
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
