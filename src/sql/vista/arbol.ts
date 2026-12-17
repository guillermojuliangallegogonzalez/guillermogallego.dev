import type { Recorrido } from '../motor/almacen';
import type { ArbolB } from '../motor/arbol-b';
import { Animacion, COLOR, plural, prepararLienzo } from './comun';

const BAJAR_UN_NIVEL = 460;
const RECORRER_HOJAS = 700;
const MAXIMO_ESCALONADO = 900;
/** La línea del camino: dos halos y el hilo. */
const TRAZOS: readonly [grosor: number, estilo: string][] = [
  [11, `rgba(${COLOR.cobreVivo}, 0.16)`],
  [5, `rgba(${COLOR.cobreVivo}, 0.32)`],
  [2, `rgb(${COLOR.cobre})`],
];

/** Un nodo del árbol real, ya colocado. Las posiciones van de 0 a 1 y se escalan al pintar. */
interface Caja {
  id: number;
  nivel: number;
  x: number;
  /** Claves que tiene frente a las que le caben. */
  ocupacion: number;
  padre: Caja | null;
  /** Por qué punto del padre cuelga, de 0 a 1. */
  enganche: number;
}

interface Medidas {
  ancho: number;
  margen: number;
  arriba: number;
  salto: number;
  anchos: number[];
}

/**
 * Dibuja todos los nodos del índice, sin resumir ninguno, y encima el camino que
 * ha seguido la búsqueda según lo que anotó el motor al ejecutarla.
 */
export class VistaArbol {
  private readonly animacion: Animacion;
  private niveles: Caja[][] = [];
  /** Cada camino: los nodos leídos, de la raíz a la última hoja. */
  private caminos: Caja[][] = [];
  private altura = 1;
  private avance = 1;
  private fondo: HTMLCanvasElement | null = null;
  private alLlegar: (nivel: number) => void = () => {};

  constructor(private readonly lienzo: HTMLCanvasElement, reducido: boolean) {
    this.animacion = new Animacion(lienzo, reducido);
    new ResizeObserver(() => {
      this.fondo = null;
      this.pintar(this.avance);
    }).observe(lienzo);
  }

  /** `alLlegar` avisa de cada nivel que alcanza el primer camino, para acompasar el texto. */
  mostrar(arbol: ArbolB, recorridos: readonly Recorrido[], alLlegar: (nivel: number) => void): void {
    this.niveles = colocar(arbol);
    const porId = new Map(this.niveles.flat().map((caja) => [caja.id, caja]));
    // Tras un DELETE algún nodo leído puede haberse fundido con otro y ya no existir.
    this.caminos = recorridos
      .map((r) => r.pasos.flatMap((paso) => porId.get(paso.nodo) ?? []))
      .filter((camino) => camino.length >= arbol.altura);
    this.altura = arbol.altura;
    this.alLlegar = alLlegar;
    this.fondo = null;
    const descripcion = `Árbol del índice: ${this.niveles.map((n) => plural(n.length, 'nodo', 'nodos')).join(', ')}, de la raíz a las hojas.`;
    this.lienzo.setAttribute('aria-label', descripcion);
    this.repetir();
  }

  repetir(): void {
    if (this.caminos.length === 0) {
      this.animacion.parar();
      this.pintar(1);
      return;
    }
    this.animacion.lanzar(this.duracion(), (avance) => this.pintar(avance));
  }

  private duracion(): number {
    return (this.altura - 1) * BAJAR_UN_NIVEL + RECORRER_HOJAS + this.retraso(this.caminos.length - 1);
  }

  private retraso(i: number): number {
    return i * Math.min(160, MAXIMO_ESCALONADO / Math.max(1, this.caminos.length - 1));
  }

  // ---------- Pintado ----------

  private pintar(avance: number): void {
    this.avance = avance;
    if (this.niveles.length === 0) return;
    const { ctx, ancho, alto } = prepararLienzo(this.lienzo);
    if (ancho === 0) return;
    const m = this.medir(ancho, alto);
    this.fondo ??= this.pintarFondo(m, ancho, alto);
    ctx.drawImage(this.fondo, 0, 0, ancho, alto);

    const tiempo = avance * this.duracion();
    this.pintarCaminos(ctx, m, tiempo);
    if (this.caminos.length > 0) this.alLlegar(Math.min(this.altura - 1, Math.floor(tiempo / BAJAR_UN_NIVEL)));
  }

  private medir(ancho: number, alto: number): Medidas {
    const margen = ancho >= 620 ? 104 : 8;
    const arriba = 46;
    const abajo = 52;
    const util = ancho - 2 * margen;
    return {
      ancho, margen, arriba,
      salto: this.altura > 1 ? (alto - arriba - abajo) / (this.altura - 1) : 0,
      anchos: this.niveles.map((nivel, i) => {
        const maximo = i === this.altura - 1 ? 22 : 92 / (i + 1);
        return Math.min(maximo, (util / nivel.length) * 0.6);
      }),
    };
  }

  private equis(m: Medidas, caja: Caja): number {
    return m.margen + caja.x * (m.ancho - 2 * m.margen);
  }

  /** El árbol en reposo no cambia durante la animación, así que se pinta una sola vez aparte. */
  private pintarFondo(m: Medidas, ancho: number, alto: number): HTMLCanvasElement {
    const copia = document.createElement('canvas');
    copia.width = this.lienzo.width;
    copia.height = this.lienzo.height;
    const ctx = copia.getContext('2d')!;
    ctx.scale(copia.width / ancho, copia.height / alto);

    this.niveles.forEach((nivel, n) => {
      const separacion = (m.ancho - 2 * m.margen) / nivel.length;
      // Cuanto más apretadas van las ramas, más tenues, y todas se apagan al alejarse del padre.
      const alfa = Math.min(0.4, Math.max(0.16, separacion / 40));
      const y = m.arriba + n * m.salto;
      const trazo = ctx.createLinearGradient(0, y - m.salto, 0, y);
      trazo.addColorStop(0, `rgba(${COLOR.hueso}, ${alfa})`);
      trazo.addColorStop(1, `rgba(${COLOR.hueso}, ${alfa * 0.35})`);
      ctx.strokeStyle = trazo;
      ctx.lineWidth = separacion < 3 ? 0.6 : 1;
      ctx.beginPath();
      for (const caja of nivel) if (caja.padre) trazar(ctx, this.rama(m, caja), 1);
      ctx.stroke();
      for (const caja of nivel) this.pintarCaja(ctx, m, caja, n === this.altura - 1 ? 0.62 : 0.2, COLOR.hueso);
    });

    if (m.margen > 60) {
      ctx.fillStyle = 'rgb(174, 180, 179)';
      ctx.font = `15px ${getComputedStyle(this.lienzo).fontFamily}`;
      ctx.textBaseline = 'middle';
      this.niveles.forEach((nivel, n) => {
        const hojas = n === this.altura - 1;
        const texto = hojas ? plural(nivel.length, 'hoja', 'hojas') : n === 0 ? 'Raíz' : plural(nivel.length, 'nodo', 'nodos');
        ctx.fillText(texto, 4, m.arriba + n * m.salto + (hojas ? 14 : 0));
      });
    }
    return copia;
  }

  /** Nodo interno: barra llena según su ocupación. Hoja: rayita cuya altura es su ocupación. */
  private pintarCaja(ctx: CanvasRenderingContext2D, m: Medidas, caja: Caja, alfa: number, color: string): void {
    const w = m.anchos[caja.nivel]!;
    const x = this.equis(m, caja) - w / 2;
    const y = m.arriba + caja.nivel * m.salto;
    if (caja.nivel === this.altura - 1) {
      ctx.fillStyle = `rgba(${color}, ${alfa})`;
      ctx.fillRect(x, y, w, 6 + 26 * caja.ocupacion);
      return;
    }
    const alto = 12;
    ctx.beginPath();
    ctx.roundRect(x, y - alto / 2, w, alto, Math.min(6, w / 2));
    ctx.fillStyle = '#121c21';
    ctx.fill();
    ctx.fillStyle = `rgba(${color}, ${alfa})`;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillRect(x, y - alto / 2, w * caja.ocupacion, alto);
    ctx.restore();
  }

  /**
   * Varias búsquedas comparten los nodos de arriba: primero se reúne lo que está
   * encendido y después se pinta una sola vez, para que la luz no se acumule.
   */
  private pintarCaminos(ctx: CanvasRenderingContext2D, m: Medidas, tiempo: number): void {
    const ramas = new Map<Caja, number>();
    const encendidas = new Map<Caja, 'conBrillo' | 'sinBrillo'>();
    this.caminos.forEach((camino, i) => {
      const propio = tiempo - this.retraso(i);
      if (propio < 0) return;
      const bajadas = this.altura - 1;
      const enHojas = (propio - bajadas * BAJAR_UN_NIVEL) / RECORRER_HOJAS;
      camino.forEach((caja, paso) => {
        if (paso > 0 && paso <= bajadas) {
          const t = suavizar((propio - (paso - 1) * BAJAR_UN_NIVEL) / BAJAR_UN_NIVEL);
          if (t > 0) ramas.set(caja, Math.max(t, ramas.get(caja) ?? 0));
        }
        // Cada nodo se enciende cuando llega la línea; las hojas enlazadas, una tras otra.
        const llegada = paso <= bajadas ? propio >= paso * BAJAR_UN_NIVEL : enHojas >= (paso - bajadas) / (camino.length - bajadas);
        if (llegada && encendidas.get(caja) !== 'conBrillo') encendidas.set(caja, paso <= bajadas ? 'conBrillo' : 'sinBrillo');
      });
    });

    // Donde hay muchas líneas juntas, cada una aporta menos luz.
    const porNivel = this.niveles.map(() => 0);
    for (const caja of ramas.keys()) porNivel[caja.nivel]!++;
    const fuerza = (caja: Caja): number => Math.min(1, 4 / Math.max(1, porNivel[caja.nivel]!));

    ctx.lineCap = 'round';
    for (const [caja, t] of ramas) {
      const curva = this.rama(m, caja);
      for (const [grosor, estilo] of TRAZOS) {
        ctx.beginPath();
        ctx.globalAlpha = grosor > 2 ? fuerza(caja) : 1;
        ctx.lineWidth = grosor;
        ctx.strokeStyle = estilo;
        trazar(ctx, curva, t);
        ctx.stroke();
      }
      ctx.globalAlpha = fuerza(caja);
      if (t < 1) brillo(ctx, ...punto(curva, t), 22);
    }
    const y = (caja: Caja): number => m.arriba + caja.nivel * m.salto;
    const esHoja = (caja: Caja): boolean => caja.nivel === this.altura - 1;
    for (const [caja, luz] of encendidas) {
      ctx.globalAlpha = fuerza(caja);
      if (luz === 'conBrillo') brillo(ctx, this.equis(m, caja), y(caja) + (esHoja(caja) ? 16 : 0), esHoja(caja) ? 34 : 46);
    }
    ctx.globalAlpha = 1;
    for (const caja of encendidas.keys()) {
      this.pintarCaja(ctx, m, caja, 1, COLOR.cobre);
      // Entre más de mil hojas una rayita de un píxel no se vería: se ensancha hasta tres.
      if (esHoja(caja) && m.anchos[caja.nivel]! < 3) {
        ctx.fillStyle = `rgb(${COLOR.cobre})`;
        ctx.fillRect(this.equis(m, caja) - 1.5, y(caja), 3, 6 + 26 * caja.ocupacion);
      }
    }
  }

  private rama(m: Medidas, caja: Caja): Curva {
    const padre = caja.padre!;
    const x0 = this.equis(m, padre) + (caja.enganche - 0.5) * m.anchos[padre.nivel]!;
    const y0 = m.arriba + padre.nivel * m.salto + 6;
    const y1 = m.arriba + caja.nivel * m.salto - (caja.nivel === this.altura - 1 ? 0 : 6);
    const medio = (y0 + y1) / 2;
    const x1 = this.equis(m, caja);
    return [[x0, y0], [x0, medio], [x1, medio], [x1, y1]];
  }
}

/** Reparte las hojas a lo ancho por igual y centra cada nodo interno sobre sus hijos. */
function colocar(arbol: ArbolB): Caja[][] {
  const niveles = arbol.niveles();
  const cajas = niveles.map((nodos, nivel) => nodos.map((nodo, i): Caja => ({
    id: nodo.id, nivel, x: (i + 0.5) / nodos.length, ocupacion: nodo.claves.length / arbol.orden, padre: null, enganche: 0.5,
  })));
  for (let n = niveles.length - 2; n >= 0; n--) {
    let primero = 0;
    niveles[n]!.forEach((nodo, i) => {
      if (nodo.esHoja) return;
      const hijos = cajas[n + 1]!.slice(primero, primero + nodo.hijos.length);
      primero += nodo.hijos.length;
      const padre = cajas[n]![i]!;
      padre.x = (hijos[0]!.x + hijos.at(-1)!.x) / 2;
      hijos.forEach((hijo, h) => {
        hijo.padre = padre;
        hijo.enganche = (h + 0.5) / hijos.length;
      });
    });
  }
  return cajas;
}

// ---------- Curvas ----------

type Punto = [x: number, y: number];
type Curva = [Punto, Punto, Punto, Punto];

const mezclar = (a: Punto, b: Punto, t: number): Punto => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Añade al trazo el tramo inicial de la curva, hasta t (De Casteljau). */
function trazar(ctx: CanvasRenderingContext2D, [a, b, c, d]: Curva, t: number): void {
  const ab = mezclar(a, b, t);
  const bc = mezclar(b, c, t);
  const cd = mezclar(c, d, t);
  const abc = mezclar(ab, bc, t);
  const bcd = mezclar(bc, cd, t);
  ctx.moveTo(...a);
  ctx.bezierCurveTo(...ab, ...abc, ...mezclar(abc, bcd, t));
}

function punto([a, b, c, d]: Curva, t: number): Punto {
  const bc = mezclar(b, c, t);
  return mezclar(mezclar(mezclar(a, b, t), bc, t), mezclar(bc, mezclar(c, d, t), t), t);
}

function brillo(ctx: CanvasRenderingContext2D, x: number, y: number, radio: number): void {
  const luz = ctx.createRadialGradient(x, y, 0, x, y, radio);
  luz.addColorStop(0, `rgba(${COLOR.cobreVivo}, 0.5)`);
  luz.addColorStop(1, `rgba(${COLOR.cobreVivo}, 0)`);
  ctx.fillStyle = luz;
  ctx.fillRect(x - radio, y - radio, radio * 2, radio * 2);
}

function suavizar(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}
