import { Animacion, COLOR, prepararLienzo } from './comun';

const DURACION = 1100;

/** Dibuja cada página de una tabla como una celda y enciende las leídas, en el orden en que están guardadas. */
export class MapaPaginas {
  private readonly animacion: Animacion;
  private total = 0;
  private leidas: number[] = [];
  private avance = 1;

  constructor(private readonly lienzo: HTMLCanvasElement, reducido: boolean) {
    this.animacion = new Animacion(lienzo, reducido);
    new ResizeObserver(() => this.pintar(this.avance)).observe(lienzo);
  }

  mostrar(total: number, leidas: ReadonlySet<number>, descripcion: string): void {
    this.total = total;
    this.leidas = [...leidas].sort((a, b) => a - b);
    this.lienzo.setAttribute('aria-label', descripcion);
    this.animacion.lanzar(DURACION, (avance) => this.pintar(avance));
  }

  private pintar(avance: number): void {
    this.avance = avance;
    const { ctx, ancho, alto } = prepararLienzo(this.lienzo);
    if (this.total === 0 || ancho === 0) return;
    const { lado, columnas } = rejilla(this.total, ancho, alto);
    const hueco = lado > 5 ? 2 : lado > 3 ? 1 : 0.5;
    const celda = (pagina: number): void => {
      ctx.rect((pagina % columnas) * lado, Math.floor(pagina / columnas) * lado, lado - hueco, lado - hueco);
    };
    ctx.beginPath();
    for (let pagina = 0; pagina < this.total; pagina++) celda(pagina);
    ctx.fillStyle = `rgba(${COLOR.hueso}, 0.13)`;
    ctx.fill();
    ctx.beginPath();
    const hasta = avance * this.total;
    for (const pagina of this.leidas) if (pagina < hasta) celda(pagina);
    ctx.fillStyle = `rgb(${COLOR.cobre})`;
    ctx.fill();
  }
}

/** La celda más grande con la que caben todas las páginas en el lienzo. */
function rejilla(total: number, ancho: number, alto: number): { lado: number; columnas: number } {
  let lado = Math.min(24, Math.max(1, Math.floor(Math.sqrt((ancho * alto) / total))));
  while (lado > 1 && Math.ceil(total / Math.floor(ancho / lado)) * lado > alto) lado--;
  return { lado, columnas: Math.max(1, Math.floor(ancho / lado)) };
}
