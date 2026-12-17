const entero = new Intl.NumberFormat('es-ES', { useGrouping: 'always', maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('es-ES', { useGrouping: 'always', maximumFractionDigits: 1 });

export const contar = (n: number): string => entero.format(n);
export const conDecimal = (n: number): string => decimal.format(n);
export const plural = (n: number, uno: string, varios: string): string => `${contar(n)} ${n === 1 ? uno : varios}`;

type Hijo = Node | string | null | false;

/** Crea un elemento. El texto entra siempre como texto: nada de lo que se escriba en la consola se interpreta como HTML. */
export function crear<K extends keyof HTMLElementTagNameMap>(
  etiqueta: K, atributos: Record<string, string> = {}, ...hijos: Hijo[]
): HTMLElementTagNameMap[K] {
  const elemento = document.createElement(etiqueta);
  for (const [nombre, valor] of Object.entries(atributos)) elemento.setAttribute(nombre, valor);
  elemento.append(...hijos.filter((h): h is Node | string => h !== null && h !== false));
  return elemento;
}

export const COLOR = { hueso: '241, 233, 220', cobre: '255, 162, 118', cobreVivo: '255, 122, 61' } as const;

/** Ajusta el lienzo a su tamaño en pantalla y devuelve el contexto ya escalado. */
export function prepararLienzo(lienzo: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; ancho: number; alto: number } {
  const ancho = lienzo.clientWidth;
  const alto = lienzo.clientHeight;
  const escala = Math.min(window.devicePixelRatio || 1, 2);
  lienzo.width = Math.round(ancho * escala);
  lienzo.height = Math.round(alto * escala);
  const ctx = lienzo.getContext('2d')!;
  ctx.setTransform(escala, 0, 0, escala, 0, 0);
  return { ctx, ancho, alto };
}

/**
 * Anima de 0 a 1 la primera vez que el elemento está a la vista. Volver a
 * llamarla corta la animación anterior; con movimiento reducido salta al final.
 */
export class Animacion {
  private cuadro = 0;
  private visible = false;
  private pendiente: (() => void) | null = null;

  constructor(elemento: Element, private readonly reducido: boolean) {
    new IntersectionObserver(([entrada]) => {
      this.visible = entrada!.isIntersecting;
      if (this.visible) this.arrancar();
    }, { threshold: 0.2 }).observe(elemento);
  }

  lanzar(milisegundos: number, pintar: (avance: number) => void): void {
    this.parar();
    if (this.reducido) return pintar(1);
    pintar(0);
    this.pendiente = () => {
      const inicio = performance.now();
      const paso = (ahora: number): void => {
        const avance = Math.min(1, Math.max(0, (ahora - inicio) / milisegundos));
        pintar(avance);
        this.cuadro = avance < 1 ? requestAnimationFrame(paso) : 0;
      };
      this.cuadro = requestAnimationFrame(paso);
    };
    if (this.visible) this.arrancar();
  }

  parar(): void {
    cancelAnimationFrame(this.cuadro);
    this.cuadro = 0;
    this.pendiente = null;
  }

  private arrancar(): void {
    const pendiente = this.pendiente;
    this.pendiente = null;
    pendiente?.();
  }
}
