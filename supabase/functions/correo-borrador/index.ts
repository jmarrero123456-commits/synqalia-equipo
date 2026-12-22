// synqalia · función correo-borrador (16/12/2026): borradores de Outlook con adjuntos para Xima (solicitud de pago de obra).
// Función aparte de «graph» para no tocar la sincronización de correo y Teams. Usa la misma cuenta de Microsoft 365
// (graph_accounts, permiso Mail.ReadWrite ya concedido).
//   POST { action: "draftNew", para, cc, asunto, texto | html, adjuntos: ["sq:obras/…"] } → { id, webLink, sinAdjuntar }
//   POST { action: "draftStatus", id } → { existe, enviado, fecha, webLink }
// El borrador se crea con id inmutable (Prefer IdType="ImmutableId"): al enviarse sigue siendo el mismo, ya en Enviados.
// Los adjuntos se leen de lib/storage con la sesión de quien lo pide (mismas reglas de acceso que en la app, sin rol de
// servicio). Hasta 3 MB van directos; los mayores, por sesión de subida (máx. 25 MB por archivo).
// Portable: solo fetch y variables de entorno; Deno.serve se cambia por un servidor HTTP de Node si hace falta.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cifrar, descifrar } from "../_shared/cifrado.ts";
import { sesionCompleta } from "../_shared/sesion.ts";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const CLIENT_ID = "7b6bfd26-646f-4330-abbc-c83be49decb5";
const CLIENT_SECRET = Deno.env.get("AZURE_CLIENT_SECRET") ?? "";
const AUTH = "https://login.microsoftonline.com/organizations/oauth2/v2.0";
const REFRESH_SCOPE = "offline_access https://graph.microsoft.com/.default";
const G = "https://graph.microsoft.com/v1.0";
const IMMUTABLE = 'IdType="ImmutableId"';

const db = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function tokenDe(acc: any): Promise<string> {
  const r = await fetch(`${AUTH}/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: "refresh_token", refresh_token: await descifrar(acc.refresh_token), scope: REFRESH_SCOPE }) });
  const j = await r.json();
  if (!r.ok) throw new Error("Microsoft 365: " + (j.error_description?.split("\r\n")[0] || j.error || "token"));
  if (j.refresh_token) await db.from("graph_accounts").update({ refresh_token: await cifrar(j.refresh_token) }).eq("owner", acc.owner);
  return j.access_token;
}
async function g(token: string, path: string, init: RequestInit = {}) {
  const r = await fetch(path.startsWith("http") ? path : G + path, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Prefer: IMMUTABLE } });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e: any = new Error(`${r.status} ${j?.error?.code || ""} ${j?.error?.message || ""}`.trim()); e.status = r.status; throw e; }
  return j;
}

const escH = (s: string) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const toHtml = (t: string) => `<div style="font-family:Aptos,Calibri,Arial,sans-serif;font-size:11pt">${String(t || "").split(/\n/).map((l) => escH(l)).join("<br>")}</div>`;
const lista = (s: string) => String(s || "").split(/[;,\s]+/).map((x) => x.trim()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)).map((address) => ({ emailAddress: { address } }));
const B64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

async function draftNew(token: string, acc: any, b: any, userJwt: string) {
  const to = lista(b.para), cc = lista(b.cc);
  if (!to.length) throw new Error("Falta un destinatario válido en «Para»");
  const texto = String(b.texto || "").trimEnd();
  // html (22/12/2026): cuerpo ya maquetado por la app (informe de la ficha de Google); va al borrador de quien lo pide
  const html = typeof b.html === "string" ? b.html.slice(0, 400000) : "";
  if (!texto && !html) throw new Error("El correo está vacío");
  const firma = String(acc.state?.firma || ""); // la firma de Outlook que ya guardó la función graph
  const draft: any = await g(token, "/me/messages", { method: "POST", body: JSON.stringify({ subject: String(b.asunto || "").trim().slice(0, 250), body: { contentType: "HTML", content: `<html><body>${html || toHtml(texto)}${firma ? "<br>" + firma : ""}</body></html>` }, toRecipients: to, ccRecipients: cc }) });
  const refs: string[] = (Array.isArray(b.adjuntos) ? b.adjuntos : []).filter((r: unknown) => typeof r === "string" && r.startsWith("sq:obras/")).slice(0, 10);
  const sinAdjuntar: string[] = [];
  if (refs.length) {
    const usr = createClient(SB_URL, SB_ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${userJwt}` } } });
    const base = `/me/messages/${encodeURIComponent(draft.id)}/attachments`;
    for (const ref of refs) {
      const path = ref.slice("sq:obras/".length);
      const name = decodeURIComponent(path.split("/").pop() || "archivo").replace(/^\d+-/, "");
      try {
        // permiso, límite y registro en la base de datos; los bytes los lee el servidor
        const { data: ok, error } = await usr.rpc("archivo_autorizar", { p_ref: ref, p_accion: "proceso", p_nombre: name });
        const { data: blob } = !error && ok?.ok ? await db.storage.from("obras").download(path) : { data: null };
        if (!blob) throw new Error("sin acceso al archivo");
        const buf = new Uint8Array(await blob.arrayBuffer());
        const contentType = blob.type || "application/pdf";
        if (buf.length <= 3 * 1024 * 1024) {
          await g(token, base, { method: "POST", body: JSON.stringify({ "@odata.type": "#microsoft.graph.fileAttachment", name, contentType, contentBytes: B64(buf) }) });
        } else if (buf.length <= 25 * 1024 * 1024) {
          const ses: any = await g(token, base + "/createUploadSession", { method: "POST", body: JSON.stringify({ AttachmentItem: { attachmentType: "file", name, size: buf.length, contentType } }) });
          const CH = 320 * 1024 * 12; // ~3,75 MB, múltiplo de 320 KB
          for (let i = 0; i < buf.length; i += CH) {
            const part = buf.subarray(i, Math.min(i + CH, buf.length));
            const r = await fetch(ses.uploadUrl, { method: "PUT", headers: { "Content-Length": String(part.length), "Content-Range": `bytes ${i}-${i + part.length - 1}/${buf.length}`, "Content-Type": "application/octet-stream" }, body: part });
            if (!r.ok) throw new Error("subida " + r.status);
          }
        } else sinAdjuntar.push(name + " (pasa de 25 MB)");
      } catch (e) { console.error("correo-borrador adjunto", (e as Error).message); sinAdjuntar.push(name); }
    }
  }
  const m: any = await g(token, `/me/messages/${encodeURIComponent(draft.id)}?$select=id,webLink`).catch(() => null);
  return { id: draft.id, webLink: m?.webLink || draft.webLink || "", sinAdjuntar };
}
async function draftStatus(token: string, id: string) {
  if (!id) throw new Error("Falta el borrador");
  try {
    const m: any = await g(token, `/me/messages/${encodeURIComponent(id)}?$select=isDraft,sentDateTime,webLink`);
    return { existe: true, enviado: m.isDraft === false, fecha: m.sentDateTime || null, webLink: m.webLink || "" };
  } catch (e) {
    if ((e as any).status === 404) return { existe: false, enviado: false };
    throw e;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
  if (!u?.user || !(await sesionCompleta(u.user, jwt))) return json({ error: "Inicia sesión de nuevo" }, 401);
  const body = await req.json().catch(() => ({}));
  const { data: acc } = await db.from("graph_accounts").select("owner,refresh_token,state").eq("owner", u.user.id).maybeSingle();
  if (!acc) return json({ error: "Microsoft 365 no está conectado. Conéctalo en Mi trabajo o usa «Abrir en mi correo»." }, 400);
  try {
    const token = await tokenDe(acc);
    if (body.action === "draftNew") return json(await draftNew(token, acc, body, jwt));
    if (body.action === "draftStatus") return json(await draftStatus(token, String(body.id || "")));
    return json({ error: "Acción no válida" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message.slice(0, 300) }, 400);
  }
});
