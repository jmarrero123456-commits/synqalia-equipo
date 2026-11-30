/* Synqalia · muestra «Xima» en el selector de zona solo a quien tiene acceso (Expansión, Works o administradores).
   El resultado se recuerda en el dispositivo: la cabecera de cada página lo aplica antes de pintar,
   así el selector de la franja de arriba no cambia de tamaño al abrir otra zona. */
(async () => {
  const pon = (si) => {
    document.documentElement.classList.toggle('sq-xima-on', !!si || /\/xima\.html$/.test(location.pathname));
    try { localStorage.setItem('sq-xima', si ? '1' : '0'); } catch (e) {}
  };
  try {
    let sb = window.__sb;
    if (!sb) {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      sb = createClient('https://bijxbyoahhbvvegvwrlu.supabase.co', 'sb_publishable_u7Zerof3GH6oB9XaNb-3lA_TmsJcYY6');
    }
    const { data: s } = await sb.auth.getSession();
    if (!s || !s.session) return; // sin sesión: se deja como estaba
    const { data, error } = await sb.rpc('xima_puede');
    if (!error) pon(!!data);
  } catch (e) { /* sin red: se deja como estaba */ }
})();
