// lib/storage de las funciones: acceso a archivos desde el servidor. Hoy Supabase Storage (buckets privados);
// mañana S3 (getSignedUrl / presigned PUT) cambiando solo este archivo. Referencias «sq:<bucket>/<ruta>», nunca públicas.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const ref = (bucket: string, path: string) => `sq:${bucket}/${path}`;
export function deRef(r: string): { bucket: string; path: string } | null {
  const m = /^sq:([a-z0-9-]+)\/(.+)$/.exec(String(r || ''));
  return m ? { bucket: m[1], path: m[2] } : null;
}
export const nombreSeguro = (n: string) =>
  String(n || 'archivo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._()+-]+/g, '_').slice(-100) || 'archivo';

export function almacen(db: SupabaseClient) {
  return {
    // Enlace de descarga que caduca (10 minutos por defecto).
    async urlFirmada(r: string, segundos = 600): Promise<string> {
      const x = deRef(r); if (!x) throw new Error('Referencia no válida');
      const { data, error } = await db.storage.from(x.bucket).createSignedUrl(x.path, segundos);
      if (error || !data) throw error || new Error('sin enlace');
      return data.signedUrl;
    },
    // Enlace para que un externo suba un archivo a una ruta fija (un solo uso, caduca en 2 horas).
    async urlSubida(bucket: string, path: string): Promise<{ url: string; ref: string }> {
      const { data, error } = await db.storage.from(bucket).createSignedUploadUrl(path);
      if (error || !data) throw error || new Error('sin enlace de subida');
      return { url: data.signedUrl, ref: ref(bucket, path) };
    },
    // Guarda bytes generados en el servidor (p. ej. adjuntos de un correo). Devuelve la referencia.
    async subir(bucket: string, path: string, bytes: Uint8Array, tipo = 'application/octet-stream'): Promise<string> {
      const { error } = await db.storage.from(bucket).upload(path, bytes, { contentType: tipo, upsert: true });
      if (error) throw error;
      return ref(bucket, path);
    },
    async bajar(r: string): Promise<Uint8Array> {
      const x = deRef(r); if (!x) throw new Error('Referencia no válida');
      const { data, error } = await db.storage.from(x.bucket).download(x.path);
      if (error || !data) throw error || new Error('sin archivo');
      return new Uint8Array(await data.arrayBuffer());
    },
    async borrar(r: string): Promise<void> {
      const x = deRef(r); if (!x) throw new Error('Referencia no válida');
      const { error } = await db.storage.from(x.bucket).remove([x.path]);
      if (error) throw error;
    },
    async existe(r: string): Promise<boolean> {
      const x = deRef(r); if (!x) return false;
      const dir = x.path.split('/').slice(0, -1).join('/'), name = x.path.split('/').pop()!;
      const { data } = await db.storage.from(x.bucket).list(dir, { search: name, limit: 5 });
      return !!data?.some((o: any) => o.name === name);
    },
  };
}
