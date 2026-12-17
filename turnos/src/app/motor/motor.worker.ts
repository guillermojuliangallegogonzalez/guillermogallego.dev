/// <reference lib="webworker" />
import { Aviso, Orden } from './mensajes';
import { optimizar } from './optimizar';

const avisar = (aviso: Aviso) => postMessage(aviso);

/** Cada orden nueva, también la de detener, sustituye a la anterior. */
let vigente = 0;

/** Entre tanda y tanda se atienden los mensajes pendientes; si no, «detener» llegaría al final. */
const cederElHilo = () => new Promise<void>((resolver) => setTimeout(resolver));

addEventListener('message', async ({ data: orden }: MessageEvent<Orden>) => {
  const turno = ++vigente;
  if (orden.tipo === 'detener') return;

  for (const progreso of optimizar(orden.problema, orden.partida, orden.opciones)) {
    avisar({ tipo: 'progreso', progreso });
    await cederElHilo();
    if (turno !== vigente) {
      avisar({ tipo: 'fin', progreso, detenido: true });
      return;
    }
    if (progreso.iteracion === progreso.iteraciones || progreso.mejorCoste === 0) {
      avisar({ tipo: 'fin', progreso, detenido: false });
      return;
    }
  }
});
