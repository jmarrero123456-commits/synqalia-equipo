// Supabase de mentira para las pruebas: sesión, tablas, funciones SQL (con el rol y las reglas RLS de verdad) y archivos en memoria.
// Lo que va a /functions/v1/pulima se pasa a la función real, que corre aparte. Solo para tools/pulima.test.ts.
import pg from 'npm:pg@8';

export const testigo = (email: string) => `x.${btoa(JSON.stringify({ email, sub: crypto.randomUUID() })).replace(/=+$/, '')}.x`;
const correoDe = (t: string) => { try { return JSON.parse(atob(t.split('.')[1])).email as string; } catch { return ''; } };
export const archivos = new Map<string, Uint8Array>();
const j = (b: unknown, s = 200) => new Response(b === undefined ? null : JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
const id = (x: string) => pg.escapeIdentifier(x);

export function servidor(db: pg.Pool, puerto: number, funcion: string) {
  return Deno.serve({ port: puerto, hostname: '127.0.0.1', onListen: () => {} }, async (req) => {
    const u = new URL(req.url), t = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    if (u.pathname.startsWith('/functions/v1/pulima')) return fetch(funcion + u.pathname.slice('/functions/v1'.length), { method: req.method, headers: req.headers, body: await req.arrayBuffer() });
    if (u.pathname === '/auth/v1/user') return correoDe(t) ? j({ id: crypto.randomUUID(), email: correoDe(t), factors: [] }) : j({ msg: 'no' }, 401);
    const obj = /^\/storage\/v1\/object\/(?:authenticated\/)?([a-z]+)(?:\/(.+))?$/.exec(u.pathname);
    if (obj) {
      if (t !== 'servicio') return j({ message: 'no' }, 403);
      const clave = `${obj[1]}/${decodeURIComponent(obj[2] || '')}`;
      if (req.method === 'GET') return archivos.has(clave) ? new Response(archivos.get(clave) as BodyInit) : j({ message: 'no existe' }, 404);
      if (req.method === 'DELETE') { for (const p of (await req.json()).prefixes) archivos.delete(`${obj[1]}/${p}`); return j([]); }
      archivos.set(clave, new Uint8Array(await req.arrayBuffer())); return j({ Key: clave, Id: '1' });
    }
    const m = /^\/rest\/v1\/(rpc\/)?(\w+)$/.exec(u.pathname);
    if (!m) return j({ message: 'ruta desconocida ' + u.pathname }, 404);
    const c = await db.connect();
    try {
      await c.query('begin');
      if (t === 'servicio') await c.query('set local role service_role');
      else { await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ email: correoDe(t) })]); await c.query(`set local role ${correoDe(t) ? 'authenticated' : 'anon'}`); }
      let r: unknown;
      if (m[1]) {
        const a = Object.entries(await req.json().catch(() => ({})) as Record<string, unknown>);
        const { rows: [f] } = await c.query('select proretset, prorettype::regtype::text t from pg_proc where proname = $1', [m[2]]);
        if (!f) throw new Error('no existe la función ' + m[2]);
        const q = await c.query(`select to_jsonb(t) v from ${id(m[2])}(${a.map(([k], i) => `${id(k)} => $${i + 1}`)}) t`, a.map(([, v]) => v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
        r = f.proretset ? q.rows.map((x: { v: unknown }) => x.v) : f.t === 'void' ? null : q.rows[0]?.v;
      } else if (req.method === 'POST') {
        const b = await req.json(), k = Object.keys(b);
        await c.query(`insert into ${id(m[2])} (${k.map(id)}) values (${k.map((_, i) => '$' + (i + 1))})`, k.map((x) => b[x])); r = null;
      } else {
        const f = [...u.searchParams].filter(([k]) => !['select', 'order', 'limit'].includes(k)), v = f.map(([, x]) => x.replace(/^(eq|ilike)\./, '')), o = u.searchParams.get('order')?.split('.');
        r = (await c.query(`select to_jsonb(t) v from ${id(m[2])} t ${f.length ? 'where ' + f.map(([k, x], i) => `${id(k)}::text ${x.startsWith('ilike.') ? 'ilike' : '='} $${i + 1}`).join(' and ') : ''} ${o ? `order by ${id(o[0])} ${o[1] === 'desc' ? 'desc' : ''}` : ''}`, v)).rows.map((x: { v: unknown }) => x.v);
      }
      await c.query('commit');
      if ((req.headers.get('Accept') || '').includes('pgrst.object')) { const x = r as unknown[]; return x.length ? j(x[0]) : j({ code: 'PGRST116', message: '0 rows', details: 'The result contains 0 rows' }, 406); }
      return j(r);
    } catch (e) { await c.query('rollback').catch(() => {}); return j({ message: (e as Error).message, code: 'P0001' }, 400); } finally { c.release(); }
  });
}
