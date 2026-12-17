/** Generador mulberry32: con la misma semilla da siempre la misma serie. */
export class Azar {
  constructor(private estado: number) {}

  /** Número en [0, 1). */
  siguiente(): number {
    this.estado = (this.estado + 0x6d2b79f5) | 0;
    let t = Math.imul(this.estado ^ (this.estado >>> 15), 1 | this.estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Entero entre los dos límites, ambos incluidos. */
  entero(minimo: number, maximo: number): number {
    return minimo + Math.floor(this.siguiente() * (maximo - minimo + 1));
  }

  elegir<T>(opciones: readonly T[]): T {
    return opciones[this.entero(0, opciones.length - 1)]!;
  }
}
