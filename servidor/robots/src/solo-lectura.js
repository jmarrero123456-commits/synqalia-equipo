// Garantía de «solo lectura» en el navegador del robot: toda petición que no sea GET/HEAD/OPTIONS se bloquea,
// salvo las direcciones permitidas expresamente (el inicio de sesión y los botones de exportar informe, que en
// muchas aplicaciones se piden con POST). Así el robot no puede guardar, borrar ni cambiar nada en la aplicación.
export async function soloLectura(context, permitidas = [], log = console) {
  const patrones = permitidas.map((p) => new RegExp(p));
  await context.route('**/*', (route) => {
    const req = route.request();
    const m = req.method();
    if (['GET', 'HEAD', 'OPTIONS'].includes(m)) return route.continue();
    if (patrones.some((p) => p.test(req.url()))) return route.continue();
    log.warn(`[solo lectura] bloqueado ${m} ${req.url()}`);
    return route.abort('blockedbyclient');
  });
}
