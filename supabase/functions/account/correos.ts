// Textos de los correos de acceso. La vista previa de «Equipo y accesos» (accesos.js) dice lo mismo: si cambia uno, cambiar el otro.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pila = (n: string) => n.trim().split(/\s+/)[0];
// Logotipo original como imagen (los correos no cargan la letra Manrope). Manual de marca: no escribirlo a mano. Archivo: icons/logo-correo-silaquia.png
const LOGO = `${(Deno.env.get('APP_URL') || 'https://app.synqalia.com').replace(/\/$/, '')}/icons/logo-correo-silaquia.png`;
const marco = (cuerpo: string) => `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.55;color:#14202E;max-width:560px">
<div style="background:#0d1015;color:#fff;padding:12px 20px"><img src="${LOGO}" width="98" height="32" alt="Silaquia" style="display:block;border:0;color:#fff;font-weight:700;font-size:18px"></div>
<div style="padding:20px;border:1px solid #E2E6EB;border-top:0">${cuerpo}</div></div>`;
const p = (t: string) => `<p style="margin:0 0 14px">${t}</p>`;
const boton = (href: string, t: string) => `<p style="margin:20px 0"><a href="${esc(href)}" style="background:#0F766E;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px;display:inline-block">${t}</a></p>`;

export function correoInvitacion(nombre: string, de: string, app: string, enlace: string) {
  return {
    asunto: 'Ya puedes entrar en Silaquia',
    texto: `Hola, ${pila(nombre)}:\n\nTe he dado acceso a Silaquia, la herramienta donde llevamos el trabajo del equipo.\n\nEntra en ${app}\n\nPulsa «Entrar con Microsoft» y usa tu cuenta de trabajo. No necesitas contraseña nueva.\n\n¿Microsoft te pide la aprobación de un administrador? Entonces crea una contraseña desde este enlace. Vale 14 días y es solo para ti:\n${enlace}\n\n${pila(de)}`,
    html: marco(p(`Hola, ${esc(pila(nombre))}:`) + p('Te he dado acceso a Silaquia, la herramienta donde llevamos el trabajo del equipo.') + boton(app, 'Entrar en Silaquia')
      + p('Pulsa «Entrar con Microsoft» y usa tu cuenta de trabajo. No necesitas contraseña nueva.')
      + p(`¿Microsoft te pide la aprobación de un administrador? Entonces <a href="${esc(enlace)}" style="color:#0F766E">crea una contraseña desde este enlace</a>. Vale 14 días y es solo para ti.`) + p(esc(pila(de)))),
  };
}
export function correoClave(nombre: string, de: string, enlace: string) {
  return {
    asunto: 'Tu nueva contraseña de Silaquia',
    texto: `Hola, ${pila(nombre)}:\n\nPon una contraseña nueva desde este enlace. Tus tareas y notas siguen igual.\n${enlace}\n\nEl enlace vale 24 horas y es solo para ti.\n\n${pila(de)}`,
    html: marco(p(`Hola, ${esc(pila(nombre))}:`) + p('Pulsa el botón para poner una contraseña nueva. Tus tareas y notas siguen igual.') + boton(enlace, 'Poner contraseña nueva')
      + p('El enlace vale 24 horas y es solo para ti.') + p(esc(pila(de)))),
  };
}
