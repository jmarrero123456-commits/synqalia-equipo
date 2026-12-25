// Texto y HTML de los correos (buzones IMAP): limpiar lo peligroso, pasar a texto y separar lo citado. Sin dependencias.
export const escH = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const car = (n: number) => { try { return String.fromCodePoint(n); } catch { return ''; } };
const decodeEnt = (t: string) => t.replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_, n) => car(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => car(parseInt(n, 16))).replace(/&amp;/gi, '&');

export function htmlATexto(h: string): string {
  return decodeEnt(String(h || '').replace(/<(head|style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+\n/g, '\n').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
}
// La web lo muestra además en un marco aislado y sin scripts: esto es la primera barrera, no la única.
export function limpiarHtml(h: string): string {
  return String(h || '')
    .replace(/<(script|iframe|object|embed|form|frameset|frame|applet)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|iframe|object|embed|form|base|link|meta)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|action|formaction|xlink:href)\s*=\s*(["']?)\s*(javascript|vbscript|data:text\/html)[^"'\s>]*\2/gi, '$1="#"')
    .slice(0, 400000);
}
export function htmlSinCita(html: string): string {
  const i = html.search(/<div[^>]*class="[^"]*(gmail_quote|moz-cite-prefix)[^"]*"|<blockquote[^>]*(type="?cite|class="[^"]*gmail_quote)|<div[^>]*id="?(x_)?divRplyFwdMsg|<div[^>]*id="?appendonsend/i);
  return i > 0 ? html.slice(0, i) : html;
}
export function textoSinCita(t: string): string {
  const i = t.search(/\n\s*(El .{5,200}(escribió|wrote):|On .{5,200}wrote:|-{2,}\s*(Mensaje original|Original Message|Forwarded message|Mensaje reenviado)\s*-{2,}|De:\s.+\n\s*(Enviado|Fecha|Sent):)/i);
  return i > 0 ? t.slice(0, i).trim() : t;
}
export const textoAHtml = (t: string) => `<div dir="ltr" style="font-family:Arial,Helvetica,sans-serif;font-size:14px">${String(t || '').split(/\n/).map((l) => escH(l)).join('<br>')}</div>`;
