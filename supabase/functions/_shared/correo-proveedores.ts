// Proveedores de correo conocidos (servidores de su documentación) y comprobación de que un servidor es público.
export interface Proveedor { id: string; nombre: string; imap_host: string; smtp_host: string; smtp_puerto: number; mx: string[] }
export const PROVEEDORES: Proveedor[] = [
  // DonDominio documenta el 587; el 465 responde con certificado válido (probado el 25/12/2026) y es el que deja usar Supabase
  { id: 'dondominio', nombre: 'DonDominio', imap_host: 'imap.dondominio.com', smtp_host: 'smtp.dondominio.com', smtp_puerto: 465, mx: ['dondominio.com'] },
  { id: 'ovh', nombre: 'OVHcloud', imap_host: 'imap.mail.ovh.net', smtp_host: 'smtp.mail.ovh.net', smtp_puerto: 465, mx: ['ovh.net'] },
  { id: 'hostinger', nombre: 'Hostinger', imap_host: 'imap.hostinger.com', smtp_host: 'smtp.hostinger.com', smtp_puerto: 465, mx: ['hostinger.com'] },
];
// 'google' y 'microsoft' se conectan con su propio botón, no con contraseña
export function proveedorPorMx(mx: string[]): string | null {
  const en = (d: string) => mx.some((m) => m === d || m.endsWith('.' + d));
  if (en('google.com') || en('googlemail.com')) return 'google';
  if (en('outlook.com')) return 'microsoft';
  return PROVEEDORES.find((p) => p.mx.some(en))?.id || null;
}
export function ipPublica(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(ip);
  if (v4) {
    const [a, b, c] = v4.slice(1).map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32)
      || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113));
  }
  // IPv6: solo direcciones globales (2000::/3), sin las de documentación ni las que envuelven una IPv4
  const h = ip.toLowerCase();
  return /^[23][0-9a-f]{3}:/.test(h) && !h.startsWith('2001:db8:') && !h.startsWith('2002:') && !h.startsWith('2001:0:') && !h.startsWith('2001::');
}
