// Prueba de lib/correo-imap contra un IMAP y un SMTP locales (nunca contra un buzón real):
//   LAB_IMAP=10993 LAB_SMTP=10465 LAB_CA=ca.pem deno run -A tools/correo-imap.test.ts
// El SMTP de prueba entrega en el mismo buzón y deja lo recibido en LAB_SALIDA (una línea JSON por correo).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import * as correo from '../supabase/functions/_shared/correo-imap.ts';
import { ipPublica, proveedorPorMx } from '../supabase/functions/_shared/correo-proveedores.ts';
import { ImapFlow } from 'npm:imapflow@2.15.1';

const E = (k: string) => (globalThis as any).Deno.env.get(k)!;
const ca = readFileSync(E('LAB_CA'), 'utf8');
correo.usarAutoridad(ca);
const host = 'mail.prueba.test', ip = '127.0.0.1';
const b: correo.Buzon = {
  id: '11111111-2222-3333-4444-555555555555', email: 'hola@pulima.es', nombre: 'Pulima', usuario: `hola${Date.now()}@pulima.es`, clave: 'clave-de-prueba',
  alias: [{ email: 'soporte@pulima.es', nombre: 'Pulima Soporte' }, { email: 'facturas@pulima.es', nombre: 'Pulima Facturación' }], firma: 'Equipo Pulima\n<b>no es html</b>',
  imap: { host, ip, puerto: Number(E('LAB_IMAP')) }, smtp: { host, ip, puerto: Number(E('LAB_SMTP')) }, color: '#0f766e',
};
const salida = () => readFileSync(E('LAB_SALIDA'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
let n = 0;
const ok = (t: string) => { n++; console.log('✓', t); };

const crudo = new ImapFlow({ host: ip, port: b.imap.puerto, secure: true, servername: host, logger: false, auth: { user: b.usuario, pass: b.clave }, tls: { ca, servername: host } } as any);
await crudo.connect();
const meter = (s: string, f = new Date(), box = 'INBOX') => crudo.append(box, Buffer.from(s.replace(/\n/g, '\r\n'), 'utf8'), [], f);
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
for (let i = 1; i <= 45; i++) await meter(`From: Rel ${i} <r${i}@x.es>\nTo: hola@pulima.es\nSubject: Relleno ${i}\nMessage-ID: <rel${i}@x.es>\nContent-Type: text/plain; charset=utf-8\n\nTexto ${i}\n`, new Date(Date.now() - (100 - i) * 3600e3));
await meter(`From: =?ISO-8859-1?Q?Bego=F1a_Ruiz?= <bego@cliente.es>
To: Soporte <SOPORTE@pulima.es>
Cc: otra@cliente.es
Subject: =?UTF-8?B?${Buffer.from('¿Podéis venir mañana?').toString('base64')}?=
Message-ID: <a1@cliente.es>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary=M

--M
Content-Type: multipart/related; boundary=R

--R
Content-Type: multipart/alternative; boundary=A

--A
Content-Type: text/plain; charset=iso-8859-1
Content-Transfer-Encoding: quoted-printable

Hola, se ha roto la ma=F1ana entera. Precio 50=80
--A
Content-Type: text/html; charset=iso-8859-1
Content-Transfer-Encoding: quoted-printable

<p onclick=3D"x()">Hola, se ha roto la <b>ma=F1ana</b></p><img src=3D"cid:foto@x"><script>alert(1)</script>
--A--
--R
Content-Type: image/png; name="foto.png"
Content-ID: <foto@x>
Content-Disposition: inline; filename="foto.png"
Content-Transfer-Encoding: base64

${png}
--R--
--M
Content-Type: application/pdf; name="=?UTF-8?Q?factura_a=C3=B1o.pdf?="
Content-Disposition: attachment; filename="=?UTF-8?Q?factura_a=C3=B1o.pdf?="
Content-Transfer-Encoding: base64

${Buffer.from('%PDF-prueba').toString('base64')}
--M--
`);
await meter('From: lista@x.es\nTo: undisclosed-recipients:;\nDelivered-To: facturas@pulima.es\nSubject: Oculto\nMessage-ID: <oc@x.es>\n\nHola\n', new Date(Date.now() - 1000));

await correo.comprobar(b); ok('comprueba entrada y salida');
await assert.rejects(correo.comprobar({ ...b, clave: 'mala' }), (e: any) => e.motivo === 'clave'); ok('contraseña mala: motivo «clave»');
await assert.rejects(correo.comprobar({ ...b, imap: { ...b.imap, host: 'otro.test' } }), /certificado/); ok('certificado de otro nombre: se rechaza');

const c = await correo.carpetas(b);
assert.deepEqual(c.carpetas.slice(0, 5).map((f) => f.nombre), ['Recibidos', 'Enviados', 'Borradores', 'Spam', 'Papelera']); assert.equal(c.carpetas[0].noLeidos, 47); ok('carpetas');

const l1 = await correo.lista(b, {}), l2 = await correo.lista(b, { next: l1.next });
assert.equal(l1.items.length, 40); assert.equal(l2.items.length, 7); assert.equal(l2.next, null);
assert.equal(new Set([...l1.items, ...l2.items].map((x: any) => x.id)).size, 47); ok('lista y página siguiente, sin repetir ni perder');
const m = l1.items[0];
assert.equal(m.asunto, '¿Podéis venir mañana?'); assert.equal(m.de.nombre, 'Begoña Ruiz'); assert.match(m.prev, /mañana entera/); assert.equal(m.adj, true); assert.equal(m.leido, false);
assert.equal(m.desde, 'soporte@pulima.es'); assert.equal(l1.items[1].desde, 'facturas@pulima.es'); assert.equal(l1.items[2].desde, 'hola@pulima.es'); ok('sabe qué dirección lo recibió (Para, alias oculto y buzón)');

const h0 = await correo.hilo(b, { conv: m.conv, marcar: false });
assert.equal((await correo.lista(b, {})).items[0].leido, false); ok('precargar no marca como leído');
const x = h0.mensajes[0];
assert.match(x.html, /mañana/); assert.doesNotMatch(x.html, /script|onclick/i); assert.match(x.html, /data:image\/png;base64,iVBOR/);
assert.deepEqual(x.adjuntos.map((a: any) => a.nombre), ['factura año.pdf']); ok('HTML limpio, imagen interna y nombre del adjunto');
assert.equal(Buffer.from((await correo.adjunto(b, { id: x.id, aid: x.adjuntos[0].id })).b64, 'base64').toString(), '%PDF-prueba'); ok('descarga el adjunto');

const r = await correo.redactar(b, { tipo: 'todos', id: x.id, texto: 'Sí, a las 10.', enviar: true, adjuntos: [{ nombre: 'año.txt', tipo: 'text/plain', b64: Buffer.from('hola').toString('base64') }] });
assert.equal(r.enviado, true); assert.equal(r.aviso, undefined);
const s = salida().at(-1);
assert.equal(s.de, 'hola@pulima.es'); assert.deepEqual(s.para.sort(), ['bego@cliente.es', 'otra@cliente.es']);
assert.match(s.crudo, /^From: Pulima Soporte <soporte@pulima\.es>/m); assert.match(s.crudo, /^In-Reply-To: <a1@cliente\.es>/m); assert.match(s.crudo, /^References: <a1@cliente\.es>/m);
assert.match(s.crudo, /&lt;b&gt;no es html/); ok('contesta desde soporte@, a los de verdad, dentro del hilo');
const h1 = await correo.hilo(b, { conv: m.conv });
assert.equal(h1.mensajes.length, 2); assert.equal(h1.mensajes[0].mio, true); assert.equal(h1.mensajes[0].desde, 'soporte@pulima.es'); assert.equal(h1.mensajes[1].verbo, 102); ok('la copia queda en Enviados y el original como respondido');
assert.equal((await correo.lista(b, {})).items.find((y: any) => y.id === m.id).leido, true); ok('abrir marca como leído');

await meter('From: bego@cliente.es\nTo: soporte@pulima.es\nSubject: RE: lo mismo\nMessage-ID: <a3@cliente.es>\nIn-Reply-To: <z@z>\nReferences: <a1@cliente.es> <z@z>\n\nVale\n');
const l3 = await correo.lista(b, {}); assert.equal(l3.items[0].conv, m.conv); assert.equal((await correo.hilo(b, { conv: m.conv, ligero: true })).mensajes.length, 3); ok('las respuestas se agrupan');

await correo.redactar(b, { tipo: 'nuevo', desde: 'facturas@pulima.es', para: 'x@y.es', asunto: 'Factura\r\nBcc: malo@z.es', texto: 'Va', enviar: true });
assert.match(salida().at(-1).crudo, /^From: .*<facturas@pulima\.es>/m); assert.doesNotMatch(salida().at(-1).crudo, /^Bcc:/m); assert.deepEqual(salida().at(-1).para, ['x@y.es']); ok('correo nuevo desde un alias; no deja colar cabeceras');
await assert.rejects(correo.redactar(b, { tipo: 'nuevo', desde: 'jefe@otro.es', para: 'x@y.es', texto: 'a', enviar: true }), /no es de este buzón/); ok('no deja enviar desde una dirección ajena');
await correo.redactar(b, { tipo: 'reenviar', id: x.id, para: 'taller@z.es', texto: '', enviar: true });
assert.match(salida().at(-1).crudo, /application\/pdf/); assert.match(salida().at(-1).crudo, /Content-Id: <foto@x>/i); ok('reenvía con adjuntos');
await correo.redactar(b, { tipo: 'reenviar', id: x.id, para: 'taller@z.es', texto: '', enviar: true, sinAdjuntos: true });
assert.doesNotMatch(salida().at(-1).crudo, /application\/pdf/); ok('reenvía sin adjuntos');
const antes = salida().length;
await assert.rejects(correo.redactar(b, { tipo: 'nuevo', para: 'rechazado@y.es', texto: 'a', enviar: true }), /no ha aceptado/); assert.equal(salida().length, antes); ok('si el servidor lo rechaza, se dice');
assert.equal((await correo.redactar(b, { tipo: 'nuevo', para: '', asunto: 'B', texto: 'a medias', enviar: false })).borrador, true);
const bor = c.carpetas.find((f) => f.nombre === 'Borradores')!; assert.equal((await correo.lista(b, { carpeta: bor.id })).items.length, 1); ok('borradores');

assert.ok((await correo.lista(b, { q: 'mañana' })).items.length >= 1); assert.equal((await correo.lista(b, { q: 'Relleno 7' })).items[0].asunto, 'Relleno 7'); ok('busca en todo el buzón');
await correo.marcar(b, { id: x.id, valor: true }, '\\Flagged'); assert.equal((await correo.lista(b, { bandera: true })).items.length, 1);
await correo.marcar(b, { id: x.id, valor: false }, '\\Seen'); assert.ok((await correo.lista(b, { ver: 'noleidos' })).items.some((y: any) => y.id === x.id)); ok('bandera y no leído');
const nueva = await correo.carpetaNueva(b, 'Año / 2027'); await correo.mover(b, { id: x.id, destino: nueva.id });
const en = await correo.lista(b, { carpeta: nueva.id }); assert.equal(en.items.length, 1); await assert.rejects(correo.abrir(b, { id: x.id }), /ya no está/); ok('carpeta nueva con ñ y mover');
await correo.mover(b, { id: en.items[0].id, destino: 'archive' }); await correo.mover(b, { id: l3.items[0].id, destino: 'deleteditems' }); ok('archivar (crea la carpeta) y eliminar');
await assert.rejects(correo.abrir({ ...b, id: '99999999-2222-3333-4444-555555555555' }, { id: x.id }), /no válida/); ok('una referencia de otro buzón no vale');
assert.ok((await correo.sugerencias(b, 'bego')).personas.some((p: any) => p.mail === 'bego@cliente.es')); ok('sugiere personas');

for (const i of ['10.0.0.1', '127.0.0.1', '169.254.169.254', '192.168.1.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '64:ff9b::a00:1']) assert.equal(ipPublica(i), false, i);
for (const i of ['8.8.8.8', '2a00:1450:4003::1']) assert.equal(ipPublica(i), true, i);
assert.equal(proveedorPorMx(['mx1.dondominio.com']), 'dondominio'); assert.equal(proveedorPorMx(['aspmx.l.google.com']), 'google'); assert.equal(proveedorPorMx(['mx.nodondominio.com']), null); ok('servidores internos fuera y proveedor reconocido');
await crudo.logout(); correo.cerrarBuzones();
console.log(`${n} comprobaciones correctas`);
