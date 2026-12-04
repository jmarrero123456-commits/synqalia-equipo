/* synqalia · Firma digital de PDF con el certificado del propio ordenador (AutoFirma). 02/12/2026
   - La firma se hace EN EL ORDENADOR de la persona: Synqalia pasa el PDF a AutoFirma (app oficial del Gobierno),
     la persona elige su certificado y pone su clave, y AutoFirma devuelve el PDF firmado (PAdES).
     La clave privada nunca sale del ordenador ni pasa por los servidores de Synqalia.
   - Comunicación: vendor/autofirma/autoscript.js (cliente oficial @firma) por WebSocket seguro con 127.0.0.1.
     No necesita servidor intermedio: nada atado a Supabase ni a Vercel.
   - En ordenador (Windows, Mac, Linux) con AutoFirma instalado.
   - En móvil/tablet (02/12/2026) con la app «Cliente móvil @firma» y el certificado instalado en el móvil. Ahí la web y la app
     no pueden hablar directamente: se usa el servidor intermedio propio (función «afirma», datos cifrados, 2 min de vida).
     En el móvil la firma no se puede colocar en una zona visible (limitación de la app).
   API: window.SQFirma = { disponible(), motivo(), firmarPdf(bytes, { nombre }) → { bytes, firmante, sha256Original, sha256Firmado } } */
(function () {
  const SRC = 'vendor/autofirma/autoscript.js?v=1.10.1';
  const DESCARGA = 'https://firmaelectronica.gob.es/Home/Descargas.html';
  const PROXY = () => ((window.__sb && window.__sb.supabaseUrl) || 'https://bijxbyoahhbvvegvwrlu.supabase.co') + '/functions/v1/afirma';
  let cargando = null, listo = false;

  const esMovil = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); // iPad con escritorio
  function disponible() { return true; }
  function motivo() { return ''; }

  function cargar() {
    if (listo) return Promise.resolve();
    if (cargando) return cargando;
    cargando = new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = SRC; sc.async = true;
      sc.onload = () => {
        try {
          const A = window.AutoScript;
          if (!A) throw new Error('no se cargó el cliente de AutoFirma');
          A.setLocale && A.setLocale('es_ES');
          if (!esMovil()) A.setAppName && A.setAppName('synqalia'); // la app del móvil no lo necesita
          if (esMovil()) { A.setForceWSMode(true); A.setServlets(PROXY(), PROXY()); } // móvil: servidor intermedio propio
          A.cargarAppAfirma();
          listo = true; res();
        } catch (e) { cargando = null; rej(e); }
      };
      sc.onerror = () => { cargando = null; rej(new Error('No se pudo cargar el componente de firma')); };
      document.head.appendChild(sc);
    });
    return cargando;
  }

  // Uint8Array ⇄ base64 por trozos (PDFs de varios MB sin bloquear el navegador)
  function aB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function deB64(b64) {
    const bin = atob(String(b64).replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function sha256(bytes) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Nombre del firmante (CN del titular) leído del certificado, sin NIF/DNI/NIE
  function firmanteDe(certB64) {
    try {
      const d = deB64(certB64);
      let last = '';
      for (let i = 0; i < d.length - 6; i++) {
        if (d[i] === 0x06 && d[i + 1] === 0x03 && d[i + 2] === 0x55 && d[i + 3] === 0x04 && d[i + 4] === 0x03) {
          let p = i + 5; const tag = d[p++]; let len = d[p++];
          if (len & 0x80) { const n = len & 0x7f; len = 0; for (let k = 0; k < n; k++) len = (len << 8) | d[p++]; }
          if (![0x0c, 0x13, 0x14, 0x16, 0x1e].includes(tag) || len > 300) continue;
          const raw = d.subarray(p, p + len);
          last = tag === 0x1e ? String.fromCharCode(...Array.from({ length: raw.length / 2 }, (_, k) => (raw[2 * k] << 8) | raw[2 * k + 1])) : new TextDecoder().decode(raw);
        }
      } // el último CN del certificado es el del titular (el primero es el del emisor)
      return last
        .replace(/\b[0-9XYZKLM]\d{7}[A-Z]\b/gi, '')   // DNI / NIE
        .replace(/\b[A-HJNPQRSUVW]\d{7}[0-9A-J]\b/gi, '') // CIF
        .replace(/\(\s*R:\s*\)/i, '').replace(/\b(NIF|DNI)\b\s*:?/gi, '')
        .replace(/\s*-\s*$|^\s*-\s*/g, '').replace(/\s{2,}/g, ' ').trim() || 'Certificado del ordenador';
    } catch { return 'Certificado del ordenador'; }
  }

  function textoError(tipo, msg) {
    const t = String(tipo || '');
    if (/Cancelled/i.test(t)) return { cancelado: true, msg: 'Firma cancelada.' };
    if (/ApplicationNotFound/i.test(t)) return esMovil()
      ? { sinApp: true, msg: 'No se ha podido abrir la app de firma. Instala «Cliente móvil @firma» (Google Play o App Store) y tu certificado en el móvil, y vuelve a intentarlo.' }
      : { sinApp: true, msg: 'No se ha podido abrir AutoFirma en este ordenador. Si no la tienes, instálala desde la web oficial y vuelve a intentarlo.', descarga: DESCARGA };
    if (/Timeout/i.test(t)) return { msg: 'La app de firma no ha respondido a tiempo. Vuelve a intentarlo.' };
    if (/Keystore|Certificate|AOCertificates/i.test(t) && /found|encontr/i.test(msg || '')) return { msg: 'AutoFirma no encuentra ningún certificado en este ordenador.' };
    return { msg: 'No se pudo firmar: ' + (msg || t || 'error de AutoFirma') };
  }

  async function firmarPdf(bytes, o = {}) {
    await cargar();
    const movil = esMovil();
    const datos = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    // En el móvil, petición mínima (sin parámetros extra): la app de Android falló (AA600006) con la petición completa.
    const params = movil ? '' : [
      'signatureSubFilter=ETSI.CAdES.detached', // PAdES
      'visibleSignature=optional',              // AutoFirma (PC) pregunta si se quiere sello visible y dónde
      'signReason=' + String(o.motivo || 'Firmado desde synqalia').replace(/[\r\n=]/g, ' '),
    ].join('\n');
    const [firmadoB64, certB64] = await new Promise((res, rej) => {
      window.AutoScript.sign(aB64(datos), movil ? 'SHA256withRSA' : 'SHA512withRSA', 'PAdES', params,
        (sig, cert) => res([sig, cert]),
        (tipo, msg) => { const x = textoError(tipo, msg); const e = new Error(x.msg); Object.assign(e, x); rej(e); });
    });
    const firmado = deB64(firmadoB64);
    if (firmado.length < 8 || String.fromCharCode(...firmado.subarray(0, 5)) !== '%PDF-') throw new Error('AutoFirma no devolvió un PDF válido.');
    return { bytes: firmado, firmante: firmanteDe(certB64), sha256Original: await sha256(datos), sha256Firmado: await sha256(firmado) };
  }

  const nombreFirmado = (n) => String(n || 'documento.pdf').replace(/(\.pdf)?$/i, '') + ' (firmado).pdf';

  window.SQFirma = { disponible, motivo, esMovil, firmarPdf, nombreFirmado, DESCARGA };
})();
