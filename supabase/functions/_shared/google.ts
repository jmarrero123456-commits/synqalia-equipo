// Ayudas comunes para las funciones que hablan con Google Business Profile (google-gestion; google-resenas tiene aún su copia).
// Token de la cuenta conectada: refresh_token cifrado con AES-GCM (TOKEN_KEY, la misma clave que Gmail), nunca sale a la web.
// Portable: solo fetch y Web Crypto.
import { env } from "./env.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

const CLIENT_ID = env("GOOGLE_CLIENT_ID") ?? "";
const CLIENT_SECRET = env("GOOGLE_CLIENT_SECRET") ?? "";
const TOKEN_KEY = env("TOKEN_KEY") ?? "";

const b64ToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").replace(/\s/g, "") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
let aesKey: CryptoKey | null = null;
async function aes() {
  if (aesKey) return aesKey;
  if (!TOKEN_KEY) throw new Error("Falta configurar TOKEN_KEY");
  const raw = b64ToBytes(TOKEN_KEY);
  if (raw.length !== 32) throw new Error("TOKEN_KEY debe tener 32 bytes");
  aesKey = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  return aesKey;
}
async function decrypt(s: string) {
  const [iv, c] = String(s).split(".");
  return new TextDecoder().decode(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(iv) }, await aes(), b64ToBytes(c))));
}

export type Con = { id: string; company_id: string; email: string; refresh_token: string; conectado_por: string | null };
const tokCache = new Map<string, { token: string; exp: number }>();
export async function tokenDe(db: SupabaseClient, c: Con): Promise<string> {
  const k = tokCache.get(c.id);
  if (k && k.exp > Date.now() + 120000) return k.token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: "refresh_token", refresh_token: await decrypt(c.refresh_token) }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (j.error === "invalid_grant") {
      await db.from("google_conexion").update({ last_error: "revocado" }).eq("id", c.id);
      throw new Error(`Google ha cortado la conexión de ${c.email}. Vuelve a conectarla en Reseñas de Google › Conexión.`);
    }
    throw new Error(j.error_description || j.error || "token de Google");
  }
  tokCache.set(c.id, { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
  return j.access_token;
}

// Petición a Google con reintentos (429 / 5xx). Lanza «Google <status>: <mensaje>».
export async function g(token: string, url: string, init: RequestInit = {}) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) };
  let r = await fetch(url, { ...init, headers });
  for (let k = 0; k < 3 && (r.status === 429 || r.status >= 500); k++) {
    await new Promise((res) => setTimeout(res, 1000 * (k + 1)));
    r = await fetch(url, { ...init, headers });
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e: any = new Error(`Google ${r.status}: ${j?.error?.message || r.statusText}`); e.status = r.status; throw e; }
  return j;
}

// «accounts/1/locations/2» o «locations/2» → «locations/2»
export const soloLoc = (s: string) => String(s || "").replace(/^.*?(locations\/)/, "locations/");
