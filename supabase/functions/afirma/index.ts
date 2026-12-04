// afirma: servidor intermedio para firmar desde el móvil con el Cliente móvil @firma (ver _shared/afirma-proxy.ts).
// Pública (sin sesión: la llama la app del móvil). Desplegar con verify_jwt = false.
// Almacén: tabla public.afirma_intercambio vía las funciones SQL afirma_put / afirma_get (PostgreSQL estándar).
import { clienteServicio } from '../_shared/auth.ts';
import { manejarAfirma, type AlmacenAfirma } from '../_shared/afirma-proxy.ts';

const almacen: AlmacenAfirma = {
  async put(id, dat) {
    const { error } = await clienteServicio().rpc('afirma_put', { p_id: id, p_dat: dat });
    if (error) throw new Error(error.message);
  },
  async get(id) {
    const { data, error } = await clienteServicio().rpc('afirma_get', { p_id: id });
    if (error) throw new Error(error.message);
    return (data as string | null) ?? null;
  },
};

Deno.serve((req) => manejarAfirma(req, almacen));
