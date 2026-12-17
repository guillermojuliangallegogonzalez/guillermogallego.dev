/** Geometría de los trazos. Los puntos van en plano: x, y, grosor, x, y, grosor… */

export interface Muestra { x: number; y: number; radio: number }

const PASO = 4;
const AFINADO = 18;

/**
 * Curva suave (Catmull-Rom) que pasa por los `cuantos` primeros puntos. Los extremos
 * se afinan al dibujar, así que un trazo a medio hacer ya tiene buena punta.
 */
export function muestrear(puntos: readonly number[], cuantos = puntos.length / 3): Muestra[] {
  const total = Math.min(puntos.length / 3, cuantos);
  const ultimo = Math.ceil(total) - 1;
  if (ultimo < 0) return [];
  const leer = (i: number): Muestra => {
    const j = Math.max(0, Math.min(ultimo, i)) * 3;
    return { x: puntos[j]!, y: puntos[j + 1]!, radio: puntos[j + 2]! / 2 };
  };
  const muestras = [leer(0)];
  for (let i = 0; i < ultimo; i++) {
    const [p0, p1, p2, p3] = [leer(i - 1), leer(i), leer(i + 1), leer(i + 2)];
    const tramos = Math.max(1, Math.min(16, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / PASO)));
    // Si el último punto está a medio aparecer, se recorre solo esa parte del tramo.
    const hasta = i === ultimo - 1 ? total - ultimo : 1;
    for (let k = 1; k <= tramos; k++) {
      const t = (k / tramos) * hasta;
      muestras.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        y: catmullRom(p0.y, p1.y, p2.y, p3.y, t),
        radio: p1.radio + (p2.radio - p1.radio) * t,
      });
    }
  }
  return afinar(muestras);
}

function catmullRom(a: number, b: number, c: number, d: number, t: number): number {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
}

function afinar(muestras: Muestra[]): Muestra[] {
  const recorrido = [0];
  for (let i = 1; i < muestras.length; i++) {
    const [a, b] = [muestras[i - 1]!, muestras[i]!];
    recorrido.push(recorrido[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const largo = recorrido.at(-1)!;
  const margen = Math.min(AFINADO, largo * 0.3);
  if (margen < 1) return muestras;
  return muestras.map((m, i) => {
    const alBorde = Math.min(recorrido[i]!, largo - recorrido[i]!);
    return { ...m, radio: m.radio * (0.3 + 0.7 * Math.sqrt(Math.min(1, alBorde / margen))) };
  });
}

/** Lo mínimo de Path2D que hace falta; permite dibujar también fuera del navegador. */
export interface Trazador {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  arc(x: number, y: number, radio: number, desde: number, hasta: number): void;
}

/**
 * Contorno de grosor variable: un círculo por muestra y un cuadrilátero entre cada dos.
 * Todas las piezas giran en el mismo sentido, así que al rellenar se funden sin huecos.
 */
export function contornear(muestras: readonly Muestra[], trazador: Trazador): void {
  muestras.forEach((b, i) => {
    trazador.moveTo(b.x + b.radio, b.y);
    trazador.arc(b.x, b.y, b.radio, 0, Math.PI * 2);
    const a = muestras[i - 1];
    if (!a) return;
    const largo = Math.hypot(b.x - a.x, b.y - a.y);
    if (largo < 0.01) return;
    const [nx, ny] = [-(b.y - a.y) / largo, (b.x - a.x) / largo];
    trazador.moveTo(a.x - nx * a.radio, a.y - ny * a.radio);
    trazador.lineTo(b.x - nx * b.radio, b.y - ny * b.radio);
    trazador.lineTo(b.x + nx * b.radio, b.y + ny * b.radio);
    trazador.lineTo(a.x + nx * a.radio, a.y + ny * a.radio);
    trazador.closePath();
  });
}

/** ¿Pasa el trazo a menos de `margen` de ese punto? */
export function tocaTrazo(puntos: readonly number[], x: number, y: number, margen: number): boolean {
  for (let i = 0; i < puntos.length; i += 3) {
    const j = Math.max(0, i - 3);
    const [ax, ay, bx, by] = [puntos[j]!, puntos[j + 1]!, puntos[i]!, puntos[i + 1]!];
    const largo2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = largo2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / largo2));
    if (Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) <= puntos[i + 2]! / 2 + margen) return true;
  }
  return false;
}

const redondear = (n: number): number => Math.round(n * 10) / 10;

/**
 * Convierte el movimiento del puntero en puntos: suaviza el temblor y decide el grosor,
 * por presión si hay lápiz y, si no, por velocidad (deprisa, más fino).
 */
export class Pluma {
  private x = 0;
  private y = 0;
  private grosor = 0;
  private momento = 0;
  private empezada = false;

  /** Punto nuevo listo para guardar, o nada si apenas se ha movido. */
  mover(x: number, y: number, momento: number, presion: number | null): number[] {
    if (!this.empezada) {
      this.empezada = true;
      [this.x, this.y, this.momento] = [x, y, momento];
      this.grosor = presion === null ? 7 : grosorPorPresion(presion);
      return this.punto();
    }
    const [nx, ny] = [this.x + (x - this.x) * 0.55, this.y + (y - this.y) * 0.55];
    const avance = Math.hypot(nx - this.x, ny - this.y);
    if (avance < 2) return [];
    const velocidad = avance / Math.max(1, momento - this.momento);
    const deseado = presion === null ? 3.4 + 5.6 / (1 + velocidad * 1.6) : grosorPorPresion(presion);
    this.grosor += (deseado - this.grosor) * 0.3;
    [this.x, this.y, this.momento] = [nx, ny, momento];
    return this.punto();
  }

  /** Remata en el sitio exacto donde se levantó. */
  levantar(x: number, y: number): number[] {
    if (Math.hypot(x - this.x, y - this.y) < 1) return [];
    [this.x, this.y] = [x, y];
    return this.punto();
  }

  private punto(): number[] {
    return [redondear(this.x), redondear(this.y), redondear(this.grosor)];
  }
}

const grosorPorPresion = (presion: number): number => 2 + presion * 10;
