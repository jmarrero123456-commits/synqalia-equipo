/* Synqalia · sesión (07/12/2026)
   Único punto de la web para saber quién ha iniciado sesión y llamar a las funciones del servidor con su sesión.
   Hoy usa Supabase Auth (window.__sb); para pasar a otro sistema (p. ej. Cognito) solo cambia este archivo.
   Las pantallas nuevas usan window.__sqSesion en vez de llamar a sb.auth directamente. */
(() => {
  if (window.__sqSesion) return;
  const sb = () => window.__sb;
  async function sesion() {
    await window.__sqReady;
    const c = sb(); if (!c) return null;
    const { data } = await c.auth.getSession();
    return (data && data.session) || null;
  }
  window.__sqSesion = {
    async usuario() { const s = await sesion(); return s ? { id: s.user.id, email: s.user.email } : null; },
    async token() { const s = await sesion(); return s ? s.access_token : ''; },
    urlFuncion: (nombre) => ((sb() && sb().supabaseUrl) || '') + '/functions/v1/' + nombre,
    clave: () => (sb() && sb().supabaseKey) || '',
  };
})();
