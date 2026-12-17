export interface Condiciones {
  /** Milisegundos que tarda un mensaje, como mínimo. */
  latencia: number;
  /** Milisegundos de más, al azar. Si supera el hueco entre dos mensajes, se adelantan. */
  variacion: number;
  /** Probabilidades, de 0 a 1. */
  perdida: number;
  duplicados: number;
}

export interface Envio {
  readonly de: string;
  readonly a: string;
  readonly texto: string;
  readonly salida: number;
  readonly llegada: number;
  /** Se decide al salir, pero nadie lo sabe hasta que no llega. */
  readonly perdido: boolean;
}

/**
 * Red de mentira que falla como una de verdad. Transporta texto, no objetos, así que las
 * réplicas no comparten memoria. No usa temporizadores: quien la usa dice qué hora es, y
 * las pruebas pueden recorrer horas de tráfico en milisegundos.
 */
export class RedSimulada {
  readonly cuentas = { enviados: 0, perdidos: 0, duplicados: 0 };
  /** Para que quien la dibuja sepa que hay algo nuevo en camino. */
  alSalir: (() => void) | null = null;
  private enCamino: Envio[] = [];
  private readonly receptores = new Map<string, (texto: string, de: string) => void>();
  private readonly cortados = new Set<string>();

  constructor(public condiciones: Condiciones, private readonly azar: () => number) {}

  conectar(nodo: string, receptor: (texto: string, de: string) => void): void {
    this.receptores.set(nodo, receptor);
  }

  cortar(nodo: string): void {
    this.cortados.add(nodo);
  }

  restablecer(nodo: string): void {
    this.cortados.delete(nodo);
  }

  estaCortado(nodo: string): boolean {
    return this.cortados.has(nodo);
  }

  get envios(): readonly Envio[] {
    return this.enCamino;
  }

  enviar(de: string, a: string, texto: string, ahora: number): void {
    if (this.cortados.has(de)) return;
    this.cuentas.enviados++;
    this.despachar(de, a, texto, ahora);
    if (this.azar() < this.condiciones.duplicados) {
      this.cuentas.duplicados++;
      this.despachar(de, a, texto, ahora);
    }
  }

  /** Entrega todo lo que debía haber llegado ya a esa hora. */
  avanzar(ahora: number): void {
    const llegan = this.enCamino.filter((envio) => envio.llegada <= ahora);
    if (llegan.length === 0) return;
    this.enCamino = this.enCamino.filter((envio) => envio.llegada > ahora);
    for (const envio of llegan.sort((a, b) => a.llegada - b.llegada)) {
      if (envio.perdido || this.cortados.has(envio.de) || this.cortados.has(envio.a)) this.cuentas.perdidos++;
      else this.receptores.get(envio.a)?.(envio.texto, envio.de);
    }
  }

  /** Olvida lo que esté en camino. */
  vaciar(): void {
    this.enCamino = [];
  }

  private despachar(de: string, a: string, texto: string, salida: number): void {
    const { latencia, variacion, perdida } = this.condiciones;
    const llegada = salida + latencia + this.azar() * variacion;
    this.enCamino.push({ de, a, texto, salida, llegada, perdido: this.azar() < perdida });
    this.alSalir?.();
  }
}
