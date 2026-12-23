# Motor IA común de Synqalia

Toda la IA de Synqalia pasa por `preguntar()` (motor.ts). Ninguna función llama al proveedor directamente.

## Flujo
1. **Reserva** (`ia_reservar`, SQL): usuario de la empresa, plan activo, techo de seguridad y saldo. Si no hay saldo o límite para el nivel *avanzado*, devuelve el *básico* (`degradado`). Aparta un coste estimado mientras dura la llamada.
2. **Llamada** al proveedor de `IA_PROVEEDOR` (`anthropic` | `bedrock`), con hasta 3 intentos si está saturada.
3. **Liquidación** (`ia_liquidar`, SQL): tokens reales → coste (tabla `ia_tarifas`) → se descuenta de la bolsa del mes, después del extra y, lo que sobre, queda como exceso (solo básico). Crea los avisos del 80 % y 100 % (`ia_avisos`, una vez por mes) para los administradores de la empresa.

## Tablas
`empresas`, `ia_planes`, `ia_saldo`, `ia_movimientos`, `ia_consumo`, `ia_tarifas`, `ia_avisos` (migración `20261128000000_motor_ia.sql`).

## Variables de entorno
| Variable | Uso |
|---|---|
| `IA_PROVEEDOR` | `anthropic` (por defecto) o `bedrock` |
| `ANTHROPIC_API_KEY` | API directa |
| `IA_MODELO_BASICO` / `IA_MODELO_AVANZADO` | por defecto `claude-sonnet-5-5` / `claude-opus-5-5` (`ANTHROPIC_MODEL` sigue valiendo para el básico) |
| `AWS_REGION` | por defecto `eu-central-1` (Fráncfort) |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` | credenciales de Bedrock |
| `IA_BEDROCK_MODELO_BASICO` / `IA_BEDROCK_MODELO_AVANZADO` | id del modelo o perfil de inferencia UE |

## Cambiar a Bedrock
Dar de alta las variables de AWS y `IA_BEDROCK_MODELO_*` y poner `IA_PROVEEDOR=bedrock`. Si Bedrock cobra distinto, añadir filas en `ia_tarifas` con `proveedor = 'bedrock'`.

## Portabilidad
`ia/` es TypeScript sin dependencias de Supabase, Vercel ni Deno (probado en Deno y en Node 22). Lo único de Supabase es `auth.ts` (sesión) y `db.ts` (llamada a las funciones SQL), que se sustituyen al migrar.

## Códigos de error
`no_autorizado`, `sin_plan`, `tope`, `saturada`, `demasiadas_peticiones`, `servicio_no_disponible` (incluye «el proveedor se ha quedado sin crédito», que queda en `ia_consumo.codigo_error = 'proveedor_sin_saldo'`), `configuracion`, `modelo`, `formato`, `peticion`, `interno`. La respuesta de error es `{ error: <texto para la pantalla>, code }`.

## Búsqueda en internet y respuesta en directo (07/12/2026)
- `peticion.busqueda_web = { max_usos }` pide que la IA pueda buscar en internet. Con Anthropic se traduce a la herramienta de servidor `web_search` (`IA_BUSQUEDA_WEB_TIPO`, por defecto `web_search_20250305`; `IA_BUSQUEDA_WEB=no` la apaga). Cada búsqueda se cobra aparte en `ia_liquidar` (`p_busquedas`, tarifa `ia_tarifas.usd_por_busqueda_web`, por defecto 0,01 $) y queda en `ia_consumo.busquedas_web`.
- **Bedrock no tiene búsqueda en internet**: el motor la quita y la IA responde sin buscar. Para tenerla en AWS habría que añadir al Asistente una herramienta propia que llame a un buscador (API de búsqueda externa) con la misma forma; el resto no cambia.
- `alEvento` en `preguntar()` recibe el texto según se escribe (y las búsquedas). Con Anthropic usa SSE (`llamarEnDirecto`); con un proveedor sin directo, llega todo de una vez al final. Si falla a mitad de respuesta no se reintenta (ya se ha enseñado texto).

## Bolsa de las fichas de Google (23/12/2026)
- `preguntar(..., { contexto: { bolsa: 'locations', local_id, accion, origen, protegida } })` anota la consulta en su ficha (`ia_consumo.local_id`, franquiciado, acción y origen) y **no toca el saldo de la empresa**. Sin `contexto`, todo sigue igual.
- Siempre modelo básico. Puede usarla quien tenga IA general o esté en `ia_locations_config.personas`; lo automático no mira el nivel.
- Al pasar `aviso_eur` / `tope_eur` se crea un aviso por ficha y mes. El tope solo para lo pedido a mano (`tope_ficha`, 402); lo automático y lo `protegida` (1-3 estrellas) siguen.
- `ia_locations_informe(empresa, mes)` da el informe; `ia_locations_cerrar()` congela el mes anterior el día 1 (`ia_locations_cierres`). Todo en SQL estándar; solo lo lee el propietario a través de `ia-saldo`.
