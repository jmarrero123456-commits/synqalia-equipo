/* CIF, NIF y NIE: limpiar lo que se escribe y comprobar la letra o el dígito de control.
   Misma regla que nif_limpio() y nif_tipo() en la base de datos, que es quien manda. */

export const limpiaNif = (t) => String(t || '').toUpperCase().replace(/[\s./-]/g, '').replace(/^ES(?=.{9}$)/, '');

const letra = (n) => 'TRWAGMYFPDXBNJZSQVHLCKE'[n % 23];

/* 'cif' (sociedad), 'nif' o 'nie' (persona física); '' si no es ninguno o la letra no cuadra */
export function tipoNif(t) {
  const k = limpiaNif(t), fin = k.slice(-1);
  if (/^\d{8}[A-Z]$/.test(k)) return letra(+k.slice(0, 8)) === fin ? 'nif' : '';
  if (/^[KLM]\d{7}[A-Z]$/.test(k)) return letra(+k.slice(1, 8)) === fin ? 'nif' : ''; // menores, residentes fuera y extranjeros sin NIE
  if (/^[XYZ]\d{7}[A-Z]$/.test(k)) return letra(+('XYZ'.indexOf(k[0]) + k.slice(1, 8))) === fin ? 'nie' : '';
  if (/^[A-HJNP-SUVW]\d{7}[0-9A-J]$/.test(k)) {
    let s = 0;
    for (let i = 1; i <= 7; i++) { const d = +k[i] * (i % 2 ? 2 : 1); s += d > 9 ? d - 9 : d; }
    const c = (10 - (s % 10)) % 10;
    return fin === String(c) || fin === 'JABCDEFGHI'[c] ? 'cif' : '';
  }
  return '';
}
