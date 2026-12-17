import { idDe, type Id, type Operacion } from '../crdt/operaciones';
import type { Replica } from '../crdt/replica';
import { cubre, fundirVersiones, mismaVersion, type Version } from '../crdt/version';
import { codificar, type Mensaje } from './mensajes';

/**
 * Mantiene al día una réplica con otra por un canal que pierde, repite y desordena.
 *
 * Los cambios se envían según se hacen. Además cada lado cuenta qué tiene con su vector
 * de versión, y el otro responde solo con la diferencia. Mientras no haya constancia de
 * que el otro lo tiene todo, se vuelve a preguntar; cuando la hay, el canal queda en silencio.
 */
export class Sincronizador {
  /** Sin conexión no se envía nada: los cambios esperan en la bitácora de la réplica. */
  conectado = true;
  /** Lo último que el otro lado ha dicho que tiene. */
  private conocida: Version = {};
  private debeAcuse = false;
  private ultimaPregunta = -Infinity;
  private readonly enVuelo = new Map<Id, number>();

  constructor(
    private readonly replica: Replica,
    private readonly enviar: (texto: string) => void,
    private readonly ahora: () => number,
    /** Milisegundos que se espera un acuse antes de dar algo por perdido. */
    private readonly paciencia: () => number,
  ) {}

  difundir(ops: readonly Operacion[]): void {
    if (!this.conectado || ops.length === 0) return;
    for (const op of ops) this.enVuelo.set(idDe(op), this.ahora());
    this.mandar({ tipo: 'cambios', ops: [...ops] });
  }

  /** Procesa un mensaje y devuelve las operaciones que eran nuevas para esta réplica. */
  recibir(mensaje: Mensaje): Operacion[] {
    if (!this.conectado) return [];
    if (mensaje.tipo === 'cambios') {
      this.debeAcuse = true;
      return this.replica.recibir(mensaje.ops);
    }
    if (mensaje.tipo === 'resumen') this.atenderResumen(mensaje.version, mensaje.pide);
    return [];
  }

  /** Se llama cada poco: acusa recibo y, si hace falta, vuelve a preguntar. */
  latido(): void {
    if (!this.conectado) return;
    const alDia = mismaVersion(this.conocida, this.replica.version);
    const tocaPreguntar = !alDia && this.ahora() - this.ultimaPregunta >= this.paciencia();
    if (tocaPreguntar) this.preguntar();
    else if (this.debeAcuse) this.resumir(false);
  }

  /** Al volver la conexión: olvida lo que estaba en vuelo y pregunta enseguida. */
  reanudar(): void {
    this.conectado = true;
    this.enVuelo.clear();
    this.preguntar();
  }

  private atenderResumen(version: Version, pide: boolean): void {
    this.conocida = fundirVersiones(this.conocida, version);
    const limite = this.ahora() - this.paciencia();
    for (const [id, salida] of this.enVuelo) if (salida <= limite) this.enVuelo.delete(id);
    this.difundir(this.replica.faltantes(this.conocida).filter((op) => !this.enVuelo.has(idDe(op))));

    const meFalta = !cubre(this.replica.version, version);
    if (pide || meFalta) this.resumir(false);
  }

  private preguntar(): void {
    this.ultimaPregunta = this.ahora();
    this.resumir(true);
  }

  private resumir(pide: boolean): void {
    this.debeAcuse = false;
    this.mandar({ tipo: 'resumen', version: this.replica.version, pide });
  }

  private mandar(mensaje: Mensaje): void {
    this.enviar(codificar(mensaje));
  }
}
