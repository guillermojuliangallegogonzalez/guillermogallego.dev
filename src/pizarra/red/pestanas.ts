import type { Operacion } from '../crdt/operaciones';
import type { Replica } from '../crdt/replica';
import { cubre } from '../crdt/version';
import { codificar, descodificar, type Mensaje } from './mensajes';

/** Lo que se usa de BroadcastChannel; las pruebas ponen uno propio. */
export interface Canal {
  postMessage(dato: unknown): void;
  onmessage: ((evento: MessageEvent) => void) | null;
}

interface Sobre {
  de: string;
  /** Sin destinatario, es para todas las pestañas. */
  para: string | null;
  texto: string;
}

/**
 * Une la misma persona abierta en varias pestañas. El canal del navegador no pierde
 * mensajes, así que basta con saludar al abrir y reenviar lo nuevo.
 *
 * No hay bucles porque solo se reenvía lo que era nuevo para quien lo recibe, y una
 * operación es nueva una sola vez en cada réplica.
 */
export class EnlacePestanas {
  conectado = true;

  constructor(
    private readonly replica: Replica,
    private readonly canal: Canal,
    /** Aviso de operaciones nuevas, para pasarlas al resto de enlaces de la réplica. */
    private readonly alRecibir: (nuevas: Operacion[]) => void,
  ) {
    canal.onmessage = ({ data }) => this.atender(data as Sobre);
  }

  /** Cuenta a las demás pestañas qué tiene esta y les pide lo que le falte. */
  saludar(): void {
    this.mandar({ tipo: 'resumen', version: this.replica.version, pide: true }, null);
  }

  difundir(ops: readonly Operacion[]): void {
    if (ops.length > 0) this.mandar({ tipo: 'cambios', ops: [...ops] }, null);
  }

  private atender(sobre: Sobre): void {
    if (!this.conectado || (sobre.para !== null && sobre.para !== this.replica.id)) return;
    const mensaje = descodificar(sobre.texto);
    if (mensaje?.tipo === 'cambios') {
      const nuevas = this.replica.recibir(mensaje.ops);
      if (nuevas.length > 0) this.alRecibir(nuevas);
    } else if (mensaje?.tipo === 'resumen') {
      const faltan = this.replica.faltantes(mensaje.version);
      if (faltan.length > 0) this.mandar({ tipo: 'cambios', ops: faltan }, sobre.de);
      if (mensaje.pide && !cubre(this.replica.version, mensaje.version)) {
        this.mandar({ tipo: 'resumen', version: this.replica.version, pide: false }, sobre.de);
      }
    }
  }

  private mandar(mensaje: Mensaje, para: string | null): void {
    if (!this.conectado) return;
    const sobre: Sobre = { de: this.replica.id, para, texto: codificar(mensaje) };
    this.canal.postMessage(sobre);
  }
}
