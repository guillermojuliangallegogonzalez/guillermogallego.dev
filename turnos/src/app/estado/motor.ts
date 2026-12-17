import { DestroyRef, inject, Service } from '@angular/core';
import { Aviso, Orden } from '../motor/mensajes';
import { Opciones, Progreso } from '../motor/optimizar';
import { Cuadrante, Problema } from '../motor/tipos';

export interface Final {
  readonly progreso: Progreso;
  readonly detenido: boolean;
}

/** Puente con el Web Worker: convierte sus mensajes en una promesa y una función de progreso. */
@Service()
export class Motor {
  private worker: Worker | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.worker?.terminate());
  }

  cuadrar(
    problema: Problema,
    partida: Cuadrante,
    opciones: Opciones,
    alProgresar: (p: Progreso) => void,
  ): Promise<Final> {
    // Se crea al usarlo por primera vez, para no cargar el motor si nadie pulsa el botón.
    const worker = (this.worker ??= new Worker(new URL('../motor/motor.worker', import.meta.url), {
      type: 'module',
    }));

    return new Promise((resolver, rechazar) => {
      worker.onmessage = ({ data: aviso }: MessageEvent<Aviso>) => {
        if (aviso.tipo === 'progreso') alProgresar(aviso.progreso);
        else resolver({ progreso: aviso.progreso, detenido: aviso.detenido });
      };
      worker.onerror = (error) => {
        worker.terminate();
        this.worker = undefined;
        rechazar(new Error(error.message || 'El Web Worker no ha podido arrancar'));
      };
      this.enviar({ tipo: 'cuadrar', problema, partida, opciones });
    });
  }

  detener(): void {
    this.enviar({ tipo: 'detener' });
  }

  private enviar(orden: Orden): void {
    this.worker?.postMessage(orden);
  }
}
