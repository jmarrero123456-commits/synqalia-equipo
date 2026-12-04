/* lib/storage del chat interno de Synqalia: TODO acceso a los archivos del chat pasa por aquí.
   Hoy usa Supabase Storage (cubo privado «chat», ruta <id del chat>/<uuid>.<ext>); mañana puede usar S3 cambiando solo este archivo.
   Solo los integrantes del chat pueden subir y leer (políticas del cubo). Para ver o descargar se pide un enlace firmado que caduca. */
(function () {
  window.__sqChatStorage = function (sb) {
    const BUCKET = 'chat';
    const cache = new Map(); // ruta → { url, exp }
    return {
      async upload(chatId, blob, mime, ext) {
        const path = `${chatId}/${crypto.randomUUID()}.${String(ext || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin'}`;
        const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: mime || 'application/octet-stream', upsert: false });
        if (error) throw error;
        return path;
      },
      async url(path, seconds = 3600, descarga) {
        const k = path + '|' + (descarga || '');
        const hit = cache.get(k);
        if (hit && hit.exp > Date.now() + 60000) return hit.url;
        const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, seconds, descarga ? { download: descarga } : undefined);
        if (error || !data) throw error || new Error('sin enlace');
        cache.set(k, { url: data.signedUrl, exp: Date.now() + seconds * 1000 });
        return data.signedUrl;
      },
      prime(path, url) { cache.set(path + '|', { url, exp: Date.now() + 3000 * 1000 }); }, // copia local mientras se sube
    };
  };
})();
