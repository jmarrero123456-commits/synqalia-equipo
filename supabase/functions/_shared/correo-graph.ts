// lib/correo vía Microsoft Graph (acuerdos): códigos de firma y documentos firmados, con HTML y adjuntos,
// desde la cuenta Microsoft conectada del remitente (tabla graph_accounts, OAuth delegado con Mail.Send).
// El correo de sistema sin cuenta (SMTP/Scaleway) está en correo.ts; para pasar los acuerdos a él solo cambia este archivo.
import { cifrar, descifrar } from './cifrado.ts';
import { clienteServicio } from './auth.ts';
import { env } from './env.ts';

export interface Adjunto { nombre: string; tipo: string; bytes: Uint8Array }
// como: buzón compartido de la empresa (p. ej. «Provalliance») desde el que sale el correo; el remitente necesita
// el permiso «Enviar como» sobre él en Microsoft 365. Si Microsoft lo rechaza, sale desde el buzón del remitente.
export interface Correo { para: string[]; cc?: string[]; asunto: string; html: string; adjuntos?: Adjunto[]; como?: { email: string; nombre?: string } | null }

const AUTH = 'https://login.microsoftonline.com/organizations/oauth2/v2.0';
const G = 'https://graph.microsoft.com/v1.0';

function b64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// Token de Graph de un usuario de Synqalia con Microsoft conectado (también lo usa el lector del correo de Maxneo).
export async function tokenDe(remitente: string): Promise<string> {
  const db = clienteServicio();
  // remitente = correo de un usuario de Synqalia con Microsoft conectado
  const { data: u } = await db.rpc('acuerdo_uid_de_email', { p_email: remitente.toLowerCase() });
  if (!u) throw new Error(`correo: ${remitente} no tiene cuenta en Synqalia`);
  const { data: acc } = await db.from('graph_accounts').select('owner,refresh_token').eq('owner', u).maybeSingle();
  if (!acc?.refresh_token) throw new Error(`correo: ${remitente} no tiene Microsoft conectado`);
  const r = await fetch(`${AUTH}/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env('AZURE_CLIENT_ID') || '7b6bfd26-646f-4330-abbc-c83be49decb5',
      client_secret: env('AZURE_CLIENT_SECRET') || '',
      grant_type: 'refresh_token', refresh_token: await descifrar(acc.refresh_token),
      scope: 'offline_access https://graph.microsoft.com/.default',
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('correo: ' + (j.error_description?.split('\r\n')[0] || j.error || 'token'));
  if (j.refresh_token) await db.from('graph_accounts').update({ refresh_token: await cifrar(j.refresh_token) }).eq('owner', acc.owner);
  return j.access_token;
}

export async function enviarCorreo(remitente: string, c: Correo): Promise<void> {
  const token = await tokenDe(remitente);
  const dir = (xs: string[] = []) => xs.filter(Boolean).map((address) => ({ emailAddress: { address } }));
  const message: Record<string, unknown> = {
    subject: c.asunto,
    body: { contentType: 'HTML', content: c.html },
    toRecipients: dir(c.para), ccRecipients: dir(c.cc),
  };
  if (c.adjuntos?.length) {
    message.attachments = c.adjuntos.map((a) => ({
      '@odata.type': '#microsoft.graph.fileAttachment', name: a.nombre, contentType: a.tipo, contentBytes: b64(a.bytes),
    }));
  }
  const enviar = (m: Record<string, unknown>) => fetch(`${G}/me/sendMail`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: m, saveToSentItems: true }),
  });
  let r: Response;
  if (c.como?.email) {
    r = await enviar({ ...message, from: { emailAddress: { address: c.como.email, name: c.como.nombre || undefined } } });
    if (!r.ok && (r.status === 403 || r.status === 400)) {
      console.warn('correo: sin permiso para enviar como ' + c.como.email + '; sale desde ' + remitente, (await r.text()).slice(0, 200));
      r = await enviar(message);
    }
  } else r = await enviar(message);
  if (!r.ok) throw new Error('correo: Graph ' + r.status + ' ' + (await r.text()).slice(0, 200));
}

export const escHtml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
