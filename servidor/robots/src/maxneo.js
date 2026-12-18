// Robot de Maxneo (solo lectura). Entra con un usuario propio, descarga los informes configurados en
// maxneo-informes.json y los sube a Synqalia («ingesta»), que los procesa en segundo plano.
//
// Variables de entorno (nunca en el código): MAXNEO_URL, MAXNEO_USUARIO, MAXNEO_CLAVE,
//   SYNQALIA_INGESTA_URL, SYNQALIA_ROBOT_TOKEN. Opcionales: MODO (descargar | descubrir), PERIODO (AAAA-MM),
//   DATOS (carpeta de trabajo, por defecto /datos), INFORMES (ruta del json de pasos).
//
// MODO=descubrir: entra, guarda una captura y la lista de menús y enlaces en DATOS/descubrir para que podamos
// escribir los pasos de cada informe. No descarga ni sube nada.
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { soloLectura } from './solo-lectura.js';
import { subirArchivo } from './synqalia.js';

const req = (n) => { const v = process.env[n]; if (!v) throw new Error(`Falta la variable ${n}`); return v; };
const MODO = process.env.MODO || 'descargar';
const DATOS = process.env.DATOS || '/datos';
const RUTA_INFORMES = process.env.INFORMES || new URL('../maxneo-informes.json', import.meta.url).pathname;
const log = (...a) => console.log(new Date().toISOString(), ...a);

// Periodo de un informe: «mes_anterior» (cierre), «mes_actual» (hasta ayer) o fijo con PERIODO=AAAA-MM.
function periodo(tipo) {
  const dd = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const hoy = new Date();
  let ini, fin;
  if (process.env.PERIODO) {
    const [y, m] = process.env.PERIODO.split('-').map(Number);
    ini = new Date(y, m - 1, 1); fin = new Date(y, m, 0);
  } else if (tipo === 'mes_actual') {
    ini = new Date(hoy.getFullYear(), hoy.getMonth(), 1); fin = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1);
    if (fin < ini) fin = ini;
  } else {
    ini = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1); fin = new Date(hoy.getFullYear(), hoy.getMonth(), 0);
  }
  const clave = `${ini.getFullYear()}-${String(ini.getMonth() + 1).padStart(2, '0')}`;
  return { desde: dd(ini), hasta: dd(fin), clave };
}
const poner = (s, p) => String(s).replaceAll('{desde}', p.desde).replaceAll('{hasta}', p.hasta).replaceAll('{periodo}', p.clave);

async function entrar(page, base, cfg) {
  await page.goto(new URL(cfg.login.ruta || '/', base).toString(), { waitUntil: 'domcontentloaded' });
  await page.locator(cfg.login.usuario).first().fill(req('MAXNEO_USUARIO'));
  await page.locator(cfg.login.clave).first().fill(req('MAXNEO_CLAVE'));
  await Promise.all([page.waitForLoadState('networkidle').catch(() => {}), page.locator(cfg.login.entrar).first().click()]);
  if (cfg.login.comprobar) await page.locator(cfg.login.comprobar).first().waitFor({ timeout: 30_000 });
  if (await page.locator(cfg.login.clave).first().isVisible().catch(() => false)) throw new Error('No se ha podido entrar en Maxneo (¿usuario o contraseña?)');
  log('Sesión iniciada en Maxneo');
}

async function descubrir(page) {
  const dir = join(DATOS, 'descubrir');
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, 'inicio.png'), fullPage: true });
  const enlaces = await page.$$eval('a, button, [role=menuitem]', (els) => els.map((e) => ({
    texto: (e.innerText || e.getAttribute('title') || '').trim().slice(0, 120), href: e.getAttribute('href') || null,
  })).filter((x) => x.texto));
  await writeFile(join(dir, 'menu.json'), JSON.stringify({ url: page.url(), enlaces }, null, 2));
  log(`Guardado en ${dir}: inicio.png y menu.json (${enlaces.length} elementos). No se ha subido nada.`);
}

async function descargarInforme(page, base, inf, dir) {
  const p = periodo(inf.periodo);
  let archivo = null;
  for (const paso of inf.pasos) {
    if (paso.ir) await page.goto(new URL(poner(paso.ir, p), base).toString(), { waitUntil: 'networkidle' });
    else if (paso.rellenar) await page.locator(paso.rellenar).first().fill(poner(paso.valor ?? '', p));
    else if (paso.elegir) await page.locator(paso.elegir).first().selectOption(poner(paso.valor ?? '', p));
    else if (paso.pulsar) { await page.locator(paso.pulsar).first().click(); await page.waitForLoadState('networkidle').catch(() => {}); }
    else if (paso.esperar) await page.locator(paso.esperar).first().waitFor({ timeout: paso.ms || 60_000 });
    else if (paso.descargar) {
      const [d] = await Promise.all([page.waitForEvent('download', { timeout: paso.ms || 120_000 }), page.locator(paso.descargar).first().click()]);
      const ext = (d.suggestedFilename().match(/\.[A-Za-z0-9]+$/) || ['.xlsx'])[0];
      archivo = join(dir, `maxneo_${inf.tipo}_${p.clave}${ext}`);
      await d.saveAs(archivo);
    }
  }
  if (!archivo) throw new Error(`El informe ${inf.tipo} no tiene paso «descargar»`);
  const r = await subirArchivo(archivo, { tipo: inf.tipo, periodo: p.clave });
  log(`${inf.tipo} ${p.clave}: ${r.duplicada ? 'ya estaba en Synqalia, sin cambios' : 'subido (ingesta ' + r.id + ')'}`);
}

async function main() {
  const base = req('MAXNEO_URL');
  const cfg = JSON.parse(await readFile(RUTA_INFORMES, 'utf8'));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.NAVEGADOR || undefined });
  const context = await browser.newContext({ acceptDownloads: true, locale: 'es-ES', timezoneId: 'Europe/Madrid' });
  await soloLectura(context, [new URL(base).origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '.*(login|auth|sesion|session)', ...(cfg.post_permitidos || [])]);
  const page = await context.newPage();
  const dir = join(DATOS, 'descargas');
  await mkdir(dir, { recursive: true });
  let fallos = 0;
  try {
    await entrar(page, base, cfg);
    if (MODO === 'descubrir') return await descubrir(page);
    const activos = (cfg.informes || []).filter((i) => i.activo);
    if (!activos.length) log('No hay informes activos en maxneo-informes.json');
    for (const inf of activos) {
      try { await descargarInforme(page, base, inf, dir); }
      catch (e) {
        fallos++; log(`ERROR en ${inf.tipo}: ${e.message}`);
        await page.screenshot({ path: join(DATOS, `error-${inf.tipo}.png`) }).catch(() => {});
      }
    }
  } finally {
    await browser.close();
    // Los informes ya están en Synqalia: no se guardan copias en el servidor.
    if (MODO !== 'descubrir') await rm(dir, { recursive: true, force: true });
  }
  if (fallos) process.exit(1);
}

main().catch((e) => { log('ERROR', e.message); process.exit(1); });
