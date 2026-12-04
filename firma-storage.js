/* lib/storage de las firmas: TODO acceso a los PDF firmados pasa por aquí.
   Hoy usa Supabase Storage (cubo privado «firmas»); mañana puede usar S3 cambiando solo este archivo.
   Ruta: <empresa>/<id de la firma>.pdf (sin nombres ni correos en la ruta, que acaba en los enlaces).
   Primero se apunta la firma en la tabla «firmas» (RLS: solo la persona que firma, en su empresa) y luego se sube el archivo:
   el cubo solo acepta un archivo si su ruta está apuntada a nombre de quien sube. Se abre con enlaces firmados que caducan. */
(function () {
  window.__sqFirmaStorage = function (sb) {
    const BUCKET = 'firmas';
    return {
      // meta: { nombre, origen, firmante, sha256Original, sha256Firmado }
      async guardar(bytes, meta) {
        const { data, error } = await sb.rpc('firma_registrar', {
          p_nombre: String(meta.nombre || 'documento (firmado).pdf').slice(0, 200),
          p_origen: meta.origen || {},
          p_firmante: String(meta.firmante || '').slice(0, 200),
          p_sha_original: meta.sha256Original || null,
          p_sha_firmado: meta.sha256Firmado || null,
          p_bytes: bytes.length,
        });
        if (error) throw error;
        const { id, path } = Array.isArray(data) ? data[0] : data;
        const up = await sb.storage.from(BUCKET).upload(path, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: false });
        if (up.error) throw up.error;
        return { id, path };
      },
      async url(path, seconds = 600, descarga) {
        const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, seconds, descarga ? { download: descarga } : undefined);
        if (error || !data) throw error || new Error('sin enlace');
        return data.signedUrl;
      },
      async lista(n = 50) {
        const { data, error } = await sb.from('firmas').select('id,nombre,firmante,origen,path,bytes,created_at').order('created_at', { ascending: false }).limit(n);
        if (error) throw error;
        return data || [];
      },
    };
  };
})();
