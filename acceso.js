/* Synqalia · doble verificación (22/12/2026). Módulo propio de acceso (lib/auth).
   window.__sqAcceso(sb) se llama justo después de comprobar que hay sesión y antes de pedir datos:
   - si la cuenta ya tiene la verificación activada y falta en esta sesión, pide el código de 6 cifras;
   - si la cuenta está obligada (administrador o members.exige_2fa) y no la tiene, la activa con un código QR.
   Devuelve si no hace falta nada; tras verificar, recarga la página. El servidor lo vuelve a comprobar (sq_pre_request y archivos).
   Hoy usa Supabase Auth (TOTP estándar, RFC 6238); para pasar a otro proveedor solo cambia «proveedor». */
(() => {
  if (window.__sqAcceso) return;
  const proveedor = (sb) => ({
    async nivel() { const { data, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel(); if (error) throw error; return data; },
    async factores() { const { data, error } = await sb.auth.mfa.listFactors(); if (error) throw error; return data; },
    async quitar(id) { const { error } = await sb.auth.mfa.unenroll({ factorId: id }); if (error) throw error; },
    async alta() { const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', issuer: 'Synqalia', friendlyName: 'Móvil ' + new Date().toISOString() }); if (error) throw error; return { id: data.id, qr: data.totp.qr_code, clave: data.totp.secret }; },
    async comprobar(id, code) { const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: id, code }); if (error) throw error; },
    async salir() { await sb.auth.signOut({ scope: 'local' }); },
  });
  const CSS = `.sqa{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:18px;overflow:auto;background:#f3f5f8;color:#0b0e13;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.sqa form{width:min(400px,100%);box-sizing:border-box;background:#fff;border:1px solid #dde2ea;border-radius:16px;padding:26px 24px;display:grid;gap:14px}
.sqa h1{font-size:20px;margin:0}.sqa p{margin:0;color:#4b5563}.sqa img{width:190px;height:190px;justify-self:center;background:#fff}
.sqa ol{margin:0;padding-left:20px;color:#4b5563}.sqa code{font-size:13px;word-break:break-all;user-select:all}
.sqa input{font:600 24px/1 ui-monospace,monospace;letter-spacing:.3em;text-align:center;padding:12px;border:1px solid #b8c0cc;border-radius:10px;width:100%;box-sizing:border-box;background:#fff;color:#0b0e13}
.sqa button{font:600 15px system-ui,sans-serif;padding:12px;border:0;border-radius:10px;background:#0b6b62;color:#fff;cursor:pointer}.sqa button[disabled]{opacity:.55}
.sqa button.l{background:none;color:#0b6b62;padding:4px}.sqa .e{color:#b42318;min-height:1.4em}`;
  const texto = (e) => { const m = String(e && e.message || e); return /factor.*not found/i.test(m) || (e && e.code === 'mfa_factor_not_found') ? 'Este código QR ya no vale. Recarga la página, borra Synqalia de la aplicación del móvil y escanea el nuevo.' : /invalid totp|invalid.*code/i.test(m) ? 'El código no es correcto o ha caducado. Escribe el que sale ahora.' : /rate|too many/i.test(m) ? 'Demasiados intentos. Espera un minuto.' : m; };
  const deRed = (e) => !navigator.onLine || (e && (e.name === 'AuthRetryableFetchError' || e.status === 0 || /failed to fetch|network|load failed/i.test(String(e.message || e))));

  const estilo = () => { if (!document.getElementById('sqa-css')) { const st = document.createElement('style'); st.id = 'sqa-css'; st.textContent = CSS; document.head.appendChild(st); } };
  function pantalla(p, { titulo, cuerpo, id }) {
    return new Promise(() => {
      estilo();
      const d = document.createElement('div'); d.className = 'sqa'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
      const f = document.createElement('form'); d.appendChild(f);
      const h = document.createElement('h1'); h.textContent = titulo; f.appendChild(h);
      cuerpo.forEach((n) => f.appendChild(n));
      const i = document.createElement('input'); Object.assign(i, { name: 'codigo', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, required: true }); i.setAttribute('aria-label', 'Código de 6 cifras'); f.appendChild(i);
      const e = document.createElement('div'); e.className = 'e'; e.setAttribute('role', 'alert'); f.appendChild(e);
      const b = document.createElement('button'); b.type = 'submit'; b.textContent = 'Comprobar'; f.appendChild(b);
      const s = document.createElement('button'); s.type = 'button'; s.className = 'l'; s.textContent = 'Salir'; f.appendChild(s);
      s.onclick = async () => { try { await p.salir(); } catch (x) { /* sin red */ } location.replace('./'); };
      let ocupado = false;
      f.onsubmit = async (ev) => {
        ev.preventDefault(); const c = i.value.replace(/\D/g, ''); if (ocupado) return;
        if (c.length !== 6) { e.textContent = 'El código tiene 6 cifras.'; return; }
        ocupado = b.disabled = true; e.textContent = '';
        try { await p.comprobar(id, c); location.reload(); /* se recarga: lo que la página pidió antes de verificar fue rechazado por el servidor */ }
        catch (x) { e.textContent = texto(x); i.value = ''; i.focus(); ocupado = b.disabled = false; }
      };
      i.oninput = () => { if (i.value.replace(/\D/g, '').length === 6) f.requestSubmit(); };
      document.body.appendChild(d); i.focus();
    });
  }
  const parrafo = (t) => { const x = document.createElement('p'); x.textContent = t; return x; };

  async function comprobar(sb) {
    const p = proveedor(sb);
    const n = await p.nivel();
    if (n.currentLevel === 'aal2') return;
    if (n.nextLevel === 'aal2') {
      const fs = (await p.factores()).totp;
      // con varios dispositivos dados de alta vale el código de cualquiera
      const uno = { ...p, async comprobar(_, c) { let err; for (const f of fs) { try { return await p.comprobar(f.id, c); } catch (x) { err = x; } } throw err; } };
      return pantalla(uno, { titulo: 'Doble verificación', id: null, cuerpo: [parrafo('Abre tu aplicación de códigos y escribe el de Synqalia.')] });
    }
    const { data: exige, error } = await sb.rpc('doble_verificacion_requerida');
    if (error) throw error;
    if (!exige) return;
    // solo se limpian altas a medias de hace más de una hora: borrar una reciente anula el QR que la persona tiene en otra pestaña
    for (const f of (await p.factores()).all.filter((x) => x.status !== 'verified' && Date.now() - Date.parse(x.created_at) > 36e5)) await p.quitar(f.id).catch(() => {});
    let a;
    try { a = await p.alta(); }
    catch (e) { if (e && e.code === 'mfa_totp_enroll_not_enabled') { console.warn('Doble verificación apagada en el servidor de acceso'); return; } throw e; }
    const ol = document.createElement('ol');
    ['Instala Microsoft Authenticator o Google Authenticator en el móvil.', 'En la aplicación, añade una cuenta y escanea este código.', 'Escribe aquí las 6 cifras que aparecen.'].forEach((t) => { const li = document.createElement('li'); li.textContent = t; ol.appendChild(li); });
    const img = document.createElement('img'); img.alt = 'Código QR para la aplicación de códigos'; img.src = a.qr;
    const cl = document.createElement('p'); cl.append('Si no puedes escanearlo, escribe esta clave: '); const co = document.createElement('code'); co.textContent = a.clave; cl.appendChild(co);
    return pantalla(p, { titulo: 'Activa la doble verificación', id: a.id, cuerpo: [parrafo('Protege tu cuenta aunque alguien sepa tu contraseña.'), ol, img, cl] });
  }
  // Si no se puede comprobar, no se entra: se explica y se deja reintentar.
  function fallo(e) {
    estilo();
    const d = document.createElement('div'); d.className = 'sqa'; const f = document.createElement('form'); d.appendChild(f);
    const h = document.createElement('h1'); h.textContent = 'No se ha podido comprobar tu acceso'; const b = document.createElement('button'); b.textContent = 'Reintentar';
    f.append(h, parrafo(texto(e)), b); f.onsubmit = (ev) => { ev.preventDefault(); location.reload(); };
    document.body.appendChild(d);
  }
  // Deja constancia de que la persona ha entrado (Equipo y accesos lo enseña). Si falla, no impide entrar. Con «Ver como» no se registra.
  const registra = (sb) => { if (!window.__sqVc) Promise.resolve(sb.rpc('acceso_registrar')).then((r) => { if (r && r.error) console.warn('acceso_registrar', r.error.message); }, () => {}); };
  let en;
  // Sin conexión se deja abrir la copia del dispositivo: sin red no se puede pedir ningún dato nuevo.
  // Después, el bloqueo por inactividad (bloqueo.js): vuelve cuando la sesión está abierta.
  const entrar = async (sb) => { let red = true; try { await comprobar(sb); } catch (e) { if (!deRed(e)) throw e; red = false; } await (await import('./bloqueo.js?v=20261224blq')).vigilar(sb, { proveedor: proveedor(sb), red }); if (red) registra(sb); };
  window.__sqAcceso = (sb) => (en = en || entrar(sb).catch((e) => { en = null; if (deRed(e)) return; fallo(e); throw e; }));
})();
