// Avisos sobre la firma electrónica: lo que cada firmante acepta antes de firmar y que se reproduce al final del certificado.
// Los datos de contacto los rellena cada empresa (Acuerdos › Ajustes); lo que falte sale del propio acuerdo. Texto propio de Synqalia Firma.
// Al aceptarse se guarda el texto exacto en el registro del acuerdo: cambiar esta plantilla no altera lo ya firmado.
export interface CfgAvisos { razon_social?: string; email?: string; telefono?: string; direccion?: string; coste_papel?: string }
export interface Apartado { t: string; p: string[] }
export interface Avisos { empresa: string; apartados: Apartado[] }

export function avisosDe(cfg: CfgAvisos | null | undefined, def: { empresa?: string; email?: string }): Avisos | null {
  const c = cfg || {}, v = (x: unknown) => String(x || '').trim();
  const empresa = v(c.razon_social) || v(def.empresa), email = v(c.email) || v(def.email);
  if (!empresa || !email) return null;
  const coste = v(c.coste_papel);
  return { empresa, apartados: [
    { t: 'Qué aceptas', p: [
      `${empresa} (en adelante, «la empresa») usa Synqalia Firma para enviarte documentos y recoger tu firma por medios electrónicos. Al aceptar estos avisos, estás de acuerdo en recibir este documento y las comunicaciones relacionadas con él en formato electrónico, y en firmarlo electrónicamente en lugar de a mano.`] },
    { t: 'Copias del documento', p: [
      'Puedes leer, descargar e imprimir el documento antes de firmarlo. Cuando firmen todas las partes, recibirás por correo el documento firmado y su certificado de firma. Guarda los dos.',
      `También puedes pedir una copia en papel a la empresa. ${coste ? `Su coste es de ${coste}.` : 'No tiene coste.'}`] },
    { t: 'Si prefieres no firmar electrónicamente', p: [
      'Puedes elegir «No quiero firmar» en la página de firma, o escribir a la empresa antes de firmar, y pedir que el trámite se haga en papel. En ese caso puede tardar más, porque habrá que enviar los documentos y esperar a recibirlos firmados.',
      'Puedes retirar en cualquier momento tu conformidad para recibir comunicaciones electrónicas futuras. Retirarla no afecta a la validez de lo que ya hayas firmado.'] },
    { t: 'Si cambias de correo electrónico', p: [
      `Avisa a la empresa en ${email}, indicando tu correo anterior y el nuevo, para que sigas recibiendo los documentos.`] },
    { t: 'Cómo contactar con la empresa', p: [
      `Para pedir copias en papel, retirar tu conformidad o cambiar tus datos: ${[empresa, `correo ${email}`, v(c.telefono) && `teléfono ${v(c.telefono)}`, v(c.direccion)].filter(Boolean).join(', ')}. Indica tu nombre completo y el número del documento.`] },
    { t: 'Qué necesitas', p: [
      'Un navegador actualizado con conexión a internet, acceso a tu correo electrónico para recibir el código de firma y un programa que abra archivos PDF.'] },
    { t: 'Datos que se registran', p: [
      'Para demostrar quién firmó y cuándo, se registran tu nombre, tu correo, la dirección IP, el tipo de dispositivo, las horas de cada paso y tu firma. Estos datos figuran en el certificado que reciben las partes.'] },
    { t: 'Tu conformidad', p: [
      'Al marcar la casilla de aceptación confirmas que has podido leer estos avisos, que puedes guardarlos o imprimirlos y que aceptas recibir y firmar este documento por medios electrónicos.'] },
  ] };
}
