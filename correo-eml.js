/* Correo listo para enviar con el PDF adjunto, sin depender de Microsoft 365 (18/12/2026).
   Se descarga un .eml con «X-Unsent: 1»: al abrirlo, Outlook lo muestra como un correo nuevo, con destinatario,
   asunto, texto y el adjunto puestos; se revisa y se pulsa Enviar. Módulo sin dependencias. */
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64txt = (t) => b64(new TextEncoder().encode(t));
const enc = (t) => /^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${b64txt(t)}?=`;
const lineas = (s) => s.replace(/.{1,76}/g, '$&\r\n');

export function eml({ para, cc, asunto, texto, html, adjuntos = [] }) {
  const sep = 'sq-' + Math.random().toString(36).slice(2);
  const h = ['X-Unsent: 1', `To: ${para}`, ...(cc ? [`Cc: ${cc}`] : []), `Subject: ${enc(asunto || '')}`, 'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${sep}"`, '', `--${sep}`, `Content-Type: text/${html ? 'html' : 'plain'}; charset=UTF-8`,
    'Content-Transfer-Encoding: base64', '', lineas(b64txt(html ? `<html><body>${html}</body></html>` : String(texto || '').replace(/\r?\n/g, '\r\n')))];
  for (const a of adjuntos) {
    const n = enc(a.nombre || 'adjunto.pdf');
    h.push(`--${sep}`, `Content-Type: ${a.tipo || 'application/pdf'}; name="${n}"`, 'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${n}"`, '', lineas(b64(a.bytes)));
  }
  h.push(`--${sep}--`, '');
  return new Blob([h.join('\r\n')], { type: 'message/rfc822' });
}

/* Descarga el .eml con el nombre del asunto. */
export function descargarEml(datos) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(eml(datos));
  a.download = (String(datos.asunto || 'correo').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 90).trim() || 'correo') + '.eml';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
