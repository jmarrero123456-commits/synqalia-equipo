/* Synqalia · capa de plataforma para Xima (estudios de apertura).
   Xima nació como artifact y usa claude.use('db' | 'sample' | 'downloads' | 'user').
   Aquí se ofrece esa misma interfaz sobre Supabase:
   - db: documentos COMPARTIDOS por empresa en la tabla xima_docs (col 'projects' y 'config'),
     con permisos por RLS (Expansión, Works y administradores; la configuración solo administradores) y en tiempo real.
   - sample: la IA de Synqalia (función «ai», con el control de gasto del Motor IA).
   - downloads: descarga normal del navegador.
   - user.canEdit(): true solo para administradores (protege la Configuración). */
(function () {
  const SUPABASE_URL = 'https://bijxbyoahhbvvegvwrlu.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_u7Zerof3GH6oB9XaNb-3lA_TmsJcYY6';
  let sb, readyResolve, readyReject;
  const ready = new Promise((r, j) => { readyResolve = r; readyReject = j; });
  ready.catch(() => {});
  let admin = false;

  function aviso(html) {
    const d = document.createElement('div');
    d.className = 'xq-aviso';
    d.innerHTML = '<div><h2>Xima</h2><p>' + html + '</p><p><a href="mi.html">Volver a Mi trabajo</a></p></div>';
    const go = () => { document.body.appendChild(d); const s = document.getElementById('splash'); if (s) s.remove(); };
    if (document.body) go(); else document.addEventListener('DOMContentLoaded', go);
  }

  (async function init() {
    try {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      sb = createClient(SUPABASE_URL, SUPABASE_KEY, window.__sqSbOpts || {}); window.__sb = sb;
      const { data } = await sb.auth.getSession();
      if (!data.session) { location.replace('./?next=xima.html'); return; }
      sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.replace('./'); });
      await window.__sqAcceso(sb);
      const [{ data: puede }, { data: adm }] = await Promise.all([sb.rpc('xima_puede'), sb.rpc('app_es_admin_empresa')]);
      admin = !!adm;
      if (!puede) { aviso('Xima está disponible para los equipos de Expansión y Works. Pide acceso al administrador de Silaquia.'); readyReject(new Error('sin acceso')); return; }
      readyResolve();
    } catch (e) {
      aviso('No se ha podido conectar con Silaquia. Comprueba la conexión y vuelve a cargar la página.');
      readyReject(e);
    }
  })();

  /* ---------- db compartida (xima_docs) ---------- */
  const cache = {}, loaded = {}, listeners = {};
  let channel = null;
  const notify = (col) => (listeners[col] || new Set()).forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
  const snapOf = (col) => {
    const docs = [...(cache[col] || new Map()).entries()].map(([id, d]) => ({ id, data: () => d, exists: true }));
    return { docs, size: docs.length, empty: !docs.length };
  };
  function loadCol(col) {
    if (!loaded[col]) loaded[col] = (async () => {
      await ready;
      const m = new Map();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from('xima_docs').select('id,data').eq('col', col).range(from, from + 999);
        if (error) throw error;
        data.forEach((r) => m.set(r.id, r.data)); if (data.length < 1000) break;
      }
      cache[col] = m; ensureChannel();
    })().catch((e) => { delete loaded[col]; throw e; });
    return loaded[col];
  }
  function ensureChannel() {
    if (channel) return;
    channel = sb.channel('xima-docs').on('postgres_changes', { event: '*', schema: 'public', table: 'xima_docs' }, (p) => {
      const row = p.eventType === 'DELETE' ? p.old : p.new; if (!row || !row.col || !cache[row.col]) return;
      if (p.eventType === 'DELETE') cache[row.col].delete(row.id); else cache[row.col].set(row.id, row.data);
      notify(row.col);
    }).subscribe();
  }
  const err = (e) => { const x = new Error(e.message || 'error'); x.code = /row-level|permission|42501/i.test(String(e.message || e.code)) ? 'invalid_argument' : 'error'; return x; };
  function docRef(col, id) {
    return {
      id,
      async get() { await loadCol(col); const d = cache[col].get(id); return { id, exists: d !== undefined, data: () => d }; },
      async set(data) {
        await ready; const clean = JSON.parse(JSON.stringify(data ?? {}));
        const { error } = await sb.from('xima_docs').upsert({ company_id: 'auto', col, id, data: clean }, { onConflict: 'company_id,col,id' });
        if (error) throw err(error);
        (cache[col] || (cache[col] = new Map())).set(id, clean); notify(col);
      },
      async update(patch) {
        const cur = (await this.get()).data() || {};
        return this.set({ ...cur, ...JSON.parse(JSON.stringify(patch ?? {})) });
      },
      async delete() {
        await ready;
        const { error } = await sb.from('xima_docs').delete().eq('col', col).eq('id', id);
        if (error) throw err(error);
        if (cache[col]) cache[col].delete(id); notify(col);
      },
      onSnapshot(cb, onErr) {
        const fn = () => { const d = (cache[col] || new Map()).get(id); cb({ id, exists: d !== undefined, data: () => d }); };
        (listeners[col] ||= new Set()).add(fn);
        loadCol(col).then(fn).catch((e) => onErr && onErr(e));
        return () => listeners[col].delete(fn);
      },
    };
  }
  const db = {
    collection(col) {
      return {
        doc: (id) => docRef(col, id),
        async get() { await loadCol(col); return snapOf(col); },
        onSnapshot(cb, onErr) {
          const fn = () => cb(snapOf(col));
          (listeners[col] ||= new Set()).add(fn);
          loadCol(col).then(fn).catch((e) => onErr && onErr(e));
          return () => listeners[col].delete(fn);
        },
      };
    },
    doc(path) { const [col, id] = path.split('/'); return docRef(col, id); },
  };

  /* ---------- IA de Synqalia ---------- */
  async function makeSample() {
    await ready;
    const call = async (prompt) => {
      let { data, error } = await sb.functions.invoke('ai', { body: { prompt: prompt + '\n\nFORMATO DE SALIDA: devuelve SOLO este JSON: {"texto": "<tu respuesta completa en Markdown, con saltos de línea \\n>"}', funcion: 'xima', nivel: 'avanzado' } });
      if (error && !data && error.context && typeof error.context.json === 'function') { try { data = await error.context.json(); } catch (e) {} }
      if (error || !data || data.error) {
        const e = new Error((data && data.error) || (error && error.message) || 'La IA no ha respondido');
        e.code = (data && data.code) === 'demasiadas_peticiones' ? 'rate_limited' : ((data && data.code) || 'ia'); throw e;
      }
      const r = data.result;
      return String((r && (r.texto != null ? r.texto : r.text)) || (typeof r === 'string' ? r : '')).trim();
    };
    return async (input, opts) => {
      const prompt = Array.isArray(input) ? input.map((x) => (x.role === 'assistant' ? 'ASISTENTE: ' : 'USUARIO: ') + x.content).join('\n\n') : String(input || '');
      const text = await call(prompt);
      if (opts && typeof opts.onText === 'function') { try { opts.onText({ text }); } catch (e) {} }
      return { text, truncated: false };
    };
  }

  /* ---------- descargas ---------- */
  const downloads = {
    async save({ filename, data }) {
      const A = await import('./archivos.js?v=20261224sil'); if (!(await A.puedeExportar('xima', filename || 'Xima'))) return;
      const blob = data instanceof Blob ? data : new Blob([data]);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename || 'archivo';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
  };

  const cacheUse = {};
  window.claude = {
    use(name) {
      if (cacheUse[name]) return cacheUse[name];
      let p;
      if (name === 'db') p = ready.then(() => db);
      else if (name === 'sample') p = makeSample().catch(() => null);
      else if (name === 'downloads') p = Promise.resolve(downloads);
      else if (name === 'user') p = ready.then(() => ({ canEdit: async () => admin }));
      else p = Promise.resolve(null);
      return (cacheUse[name] = p);
    },
  };
})();
