// Comprueba que el token del robot es válido y que el servidor llega a Synqalia.
import { latido } from './synqalia.js';
latido().then((r) => console.log('Conectado con Synqalia como', r.robot, `(${r.origen})`))
  .catch((e) => { console.error(e.message); process.exit(1); });
