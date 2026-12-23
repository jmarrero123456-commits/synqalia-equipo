// lib/correo de las funciones: TODO envío de correo automático (a proveedores y otros externos) pasa por aquí.
// El adaptador se elige con variables de entorno, así cambiar de servicio no toca el resto del código:
//   CORREO_ADAPTADOR = smtp | scaleway        (por defecto smtp si hay SMTP_HOST; sin configurar: no envía y lo dice)
//   CORREO_REMITENTE = obrasprovalliance@synqalia.com (por defecto SMTP_USER)      CORREO_NOMBRE = Obras Provalliance
//   smtp:     SMTP_HOST, SMTP_PORT (465, SSL), SMTP_USER, SMTP_PASS
//   scaleway: SCW_SECRET_KEY, SCW_PROJECT_ID, SCW_REGION (fr-par)
//   sin buzón de sistema: el correo sale desde el Outlook de la persona de Synqalia indicada en «desde» (su Microsoft
//   365 conectado, Graph delegado con Mail.Send; correo-graph.ts). Así lo pidió Jaime (18/12): desde el correo de Olga.
// Portable: en un servidor Node propio se usa tal cual (nodemailer y fetch).
import { env } from './env.ts';
import { enviarCorreo as enviarGraph } from './correo-graph.ts';

// html: opcional; si no va, se monta uno sencillo a partir del texto.
export interface Correo { para: string; asunto: string; texto: string; html?: string; responderA?: string | null; nombre?: string; desde?: string | null }

const adaptador = () => env('CORREO_ADAPTADOR') || (env('SMTP_HOST') ? 'smtp' : undefined);
const remitente = () => env('CORREO_REMITENTE') || (adaptador() === 'smtp' ? env('SMTP_USER') : undefined);

// Buzón de sistema (SMTP o Scaleway) configurado.
export function correoSistema(): boolean {
  const a = adaptador();
  if (!remitente()) return false;
  if (a === 'smtp') return !!(env('SMTP_HOST') && env('SMTP_USER') && env('SMTP_PASS'));
  if (a === 'scaleway') return !!(env('SCW_SECRET_KEY') && env('SCW_PROJECT_ID'));
  return false;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Versión HTML sencilla: párrafos y enlaces pulsables.
function html(texto: string): string {
  const cuerpo = esc(texto).split(/\n{2,}/).map((p) =>
    `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>').replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" style="color:#2b4fd8">$1</a>')}</p>`).join('');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#0b0e13;max-width:560px">${cuerpo}</div>`;
}

let _smtp: any = null;
async function smtp() {
  if (_smtp) return _smtp;
  const nm: any = await import('npm:nodemailer@6.9.16');
  const port = Number(env('SMTP_PORT') || 465);
  _smtp = (nm.default || nm).createTransport({
    host: env('SMTP_HOST'), port, secure: port === 465,
    auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
  });
  return _smtp;
}

export async function enviarCorreo(c: Correo): Promise<void> {
  const a = adaptador();
  if (!correoSistema()) {
    if (!c.desde) throw new Error('El correo de salida no está configurado');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.para)) throw new Error('Destinatario no válido');
    await enviarGraph(c.desde, { para: [c.para], asunto: c.asunto, html: (c.html || html(c.texto)) });
    return;
  }
  const de = remitente()!, nombre = env('CORREO_NOMBRE') || c.nombre || 'Synqalia';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.para)) throw new Error('Destinatario no válido');
  if (a === 'smtp') {
    const t = await smtp();
    await t.sendMail({ from: { name: nombre, address: de }, to: c.para, replyTo: c.responderA || undefined,
      subject: c.asunto, text: c.texto, html: (c.html || html(c.texto)) });
    return;
  }
  if (a === 'scaleway') {
    const region = env('SCW_REGION') || 'fr-par';
    const r = await fetch(`https://api.scaleway.com/transactional-email/v1alpha1/regions/${region}/emails`, {
      method: 'POST',
      headers: { 'X-Auth-Token': env('SCW_SECRET_KEY')!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: { email: de, name: nombre }, to: [{ email: c.para }], subject: c.asunto, text: c.texto,
        html: (c.html || html(c.texto)), project_id: env('SCW_PROJECT_ID'),
        additional_headers: c.responderA ? [{ key: 'Reply-To', value: c.responderA }] : [] }),
    });
    if (!r.ok) throw new Error('Scaleway ' + r.status + ' ' + (await r.text()).slice(0, 200));
    return;
  }
  throw new Error('Adaptador de correo desconocido');
}
