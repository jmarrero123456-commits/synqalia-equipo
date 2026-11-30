/* Synqalia · muestra «Xima» en el selector de zona solo a quien tiene acceso (Expansión, Works o administradores). */
(async () => {
  try {
    let sb = window.__sb;
    if (!sb) {
      const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      sb = createClient('https://bijxbyoahhbvvegvwrlu.supabase.co', 'sb_publishable_u7Zerof3GH6oB9XaNb-3lA_TmsJcYY6');
    }
    const { data: s } = await sb.auth.getSession();
    if (!s || !s.session) return;
    const { data } = await sb.rpc('xima_puede');
    if (data) document.documentElement.classList.add('sq-xima-on');
  } catch (e) { /* sin acceso o sin red: el enlace sigue oculto */ }
})();
