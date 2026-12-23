// Tipos del Motor IA. El formato de mensajes es el de Claude (Messages API), igual en la API de Anthropic y en Bedrock.
export type Nivel = 'basico' | 'avanzado';

export const FUNCIONES = [
  'sugerida', 'resumen', 'perfeccionar', 'tareas', 'asistente', 'asistente_voz', 'chat', 'dictado', 'vera', 'general',
  'correo', 'teams', // trabajos de fondo: clasificar el correo y los chats de Teams (función graph)
  'resenas', // trabajo de fondo: leer las reseñas de Google de los salones (función google-resenas)
] as const;
export type Funcion = typeof FUNCIONES[number];

// Consultas de las fichas de Google (23/12/2026): se apuntan al salón y no gastan el bono de la empresa.
// «protegida» = no la para el tope de la ficha (reseñas de 1 a 3 estrellas). Lo automático tampoco se para.
export interface ContextoUso {
  bolsa: 'locations';
  local_id: number | null;
  accion: 'leer' | 'historico' | 'borrador';
  origen: 'persona' | 'automatico';
  protegida?: boolean;
}

export interface PeticionModelo {
  system?: string;
  messages: any[];
  tools?: any[];
  tool_choice?: any;
  max_tokens: number;
  // Búsqueda en internet (07/12/2026). Genérica: cada proveedor la traduce a su herramienta. Si el proveedor no la tiene
  // (hoy Bedrock), el motor la quita y la IA responde sin buscar.
  busqueda_web?: { max_usos?: number };
}

export interface Uso { entrada: number; salida: number; cache_lectura: number; cache_escritura: number; busquedas_web?: number }

export interface RespuestaModelo {
  content: any[];
  stop_reason: string;
  uso: Uso;
  modelo: string;
}

// Lo que se va recibiendo mientras el modelo escribe (respuesta en directo).
export type EventoModelo =
  | { tipo: 'texto'; texto: string }
  | { tipo: 'busqueda'; consulta: string };

export interface Proveedor {
  nombre: string; // 'anthropic' | 'bedrock'
  configurado(): boolean;
  modelo(nivel: Nivel): string;
  llamar(modelo: string, peticion: PeticionModelo): Promise<RespuestaModelo>;
  // Opcionales: respuesta en directo y búsqueda en internet.
  llamarEnDirecto?(modelo: string, peticion: PeticionModelo, alEvento: (e: EventoModelo) => void): Promise<RespuestaModelo>;
  busquedaWeb?(): boolean;
}

// Acceso a la base de datos que necesita el motor: solo llamadas a funciones SQL (ia_reservar, ia_liquidar).
// Hoy lo implementa supabase-js; en un servidor propio, un cliente pg con `select fn(...)`.
export interface BaseDatos {
  rpc<T = any>(funcion: string, args: Record<string, unknown>): Promise<T>;
}
