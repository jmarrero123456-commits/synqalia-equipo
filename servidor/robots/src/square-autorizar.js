// Autoriza UNA VEZ al robot de Square con permisos de solo lectura (OAuth oficial de Square).
// Se ejecuta en el servidor: `docker compose run --rm square node src/square-autorizar.js`
//  1. Enseña la dirección de Square donde el dueño de la cuenta acepta los permisos de lectura.
//  2. Square vuelve a la dirección de retorno de la aplicación (SQUARE_RETORNO) con ?code=… en la barra de direcciones.
//  3. Se pega aquí ese código y el script imprime el SQUARE_REFRESH_TOKEN, que se copia a /srv/robots/.env.
// El permiso se retira cuando se quiera en Square › Cuenta › Aplicaciones (o revocando la aplicación).
import { createInterface } from 'node:readline/promises';
import { randomBytes } from 'node:crypto';

const req = (n) => { const v = process.env[n]; if (!v) throw new Error(`Falta la variable ${n}`); return v; };
const PERMISOS = ['MERCHANT_PROFILE_READ', 'ORDERS_READ', 'ITEMS_READ', 'APPOINTMENTS_READ', 'APPOINTMENTS_ALL_READ', 'EMPLOYEES_READ'];

async function main() {
  const id = req('SQUARE_CLIENT_ID'), secreto = req('SQUARE_CLIENT_SECRET');
  const estado = randomBytes(16).toString('hex');
  const url = new URL('https://connect.squareup.com/oauth2/authorize');
  url.searchParams.set('client_id', id);
  url.searchParams.set('scope', PERMISOS.join(' '));
  url.searchParams.set('session', 'false');
  url.searchParams.set('state', estado);
  if (process.env.SQUARE_RETORNO) url.searchParams.set('redirect_uri', process.env.SQUARE_RETORNO);
  console.log('\n1) Abre esta dirección con la cuenta de Square de los salones y pulsa «Permitir»:\n\n' + url + '\n');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const pegado = (await rl.question('2) Pega aquí la dirección completa a la que te ha llevado Square (o solo el code): ')).trim();
  rl.close();
  let code = pegado;
  if (/^https?:/.test(pegado)) {
    const u = new URL(pegado);
    if (u.searchParams.get('state') !== estado) throw new Error('El estado no coincide: vuelve a empezar');
    code = u.searchParams.get('code') || '';
  }
  if (!code) throw new Error('No hay código');
  const r = await fetch('https://connect.squareup.com/oauth2/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Square-Version': process.env.SQUARE_VERSION || '2025-01-23' },
    body: JSON.stringify({ client_id: id, client_secret: secreto, grant_type: 'authorization_code', code,
      ...(process.env.SQUARE_RETORNO ? { redirect_uri: process.env.SQUARE_RETORNO } : {}) }),
  });
  const j = await r.json();
  if (!r.ok || !j.refresh_token) throw new Error('Square no ha dado el permiso: ' + JSON.stringify(j.errors || j));
  console.log('\n3) Copia esta línea en /srv/robots/.env (no la compartas):\n\nSQUARE_REFRESH_TOKEN=' + j.refresh_token + '\n');
}

main().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
