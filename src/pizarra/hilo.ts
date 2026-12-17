import { sinMovimiento } from '../comun/pagina';
import { TONOS } from './paleta';
import type { Envio, RedSimulada } from './red/red-simulada';

const SEPARACION_MAXIMA = 16;

/** El cable entre las dos pizarras. Cada punto es un mensaje de verdad de la red simulada. */
export class Hilo {
  private readonly ctx: CanvasRenderingContext2D;
  private fotograma = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly red: RedSimulada) {
    this.ctx = canvas.getContext('2d')!;
    red.alSalir = () => this.pedir();
    new ResizeObserver(() => this.pedir()).observe(canvas);
  }

  pedir(): void {
    if (this.fotograma === 0) this.fotograma = requestAnimationFrame((ahora) => this.pintar(ahora));
  }

  private pintar(ahora: number): void {
    this.fotograma = 0;
    const { canvas, ctx } = this;
    const [ancho, alto] = [canvas.clientWidth, canvas.clientHeight];
    if (ancho === 0 || alto === 0) return;
    const px = Math.min(3, devicePixelRatio || 1);
    if (canvas.width !== Math.round(ancho * px) || canvas.height !== Math.round(alto * px)) {
      canvas.width = Math.round(ancho * px);
      canvas.height = Math.round(alto * px);
    }
    ctx.setTransform(px, 0, 0, px, 0, 0);
    ctx.clearRect(0, 0, ancho, alto);

    // Va de una pizarra a otra por el lado corto: en horizontal en pantallas anchas, en vertical en el móvil.
    const tumbado = ancho < alto;
    const largo = tumbado ? ancho : alto;
    const medio = (tumbado ? alto : ancho) / 2;
    const situar = (avance: number, desvio: number): [number, number] =>
      tumbado ? [avance * largo, medio + desvio] : [medio + desvio, avance * largo];

    const tramo = (desde: number, hasta: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(...situar(desde, 0));
      ctx.lineTo(...situar(hasta, 0));
      ctx.stroke();
    };
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    const [anaCortada, leoCortado] = [this.red.estaCortado('ana'), this.red.estaCortado('leo')];
    tramo(0.04, anaCortada ? 0.14 : 0.5, anaCortada ? TONOS.cobre : '#33474f');
    tramo(leoCortado ? 0.86 : 0.5, 0.96, leoCortado ? TONOS.petroleo : '#33474f');

    if (!sinMovimiento) for (const envio of this.red.envios) this.pintarEnvio(envio, ahora, situar);
    if (this.red.envios.length > 0) this.pedir();
  }

  private pintarEnvio(envio: Envio, ahora: number, situar: (avance: number, desvio: number) => [number, number]): void {
    const { ctx } = this;
    const avance = Math.max(0, Math.min(1, (ahora - envio.salida) / Math.max(1, envio.llegada - envio.salida)));
    const importante = envio.texto.startsWith('{"tipo":"cambios"');
    // Los mensajes perdidos, y los que iban a una pizarra sin conexión, caen a medio camino.
    const cae = envio.perdido || this.red.estaCortado(envio.a) || this.red.estaCortado(envio.de);
    const caida = cae ? Math.max(0, avance - 0.45) / 0.55 : 0;
    const carril = Math.sin(envio.salida * 12.9898) * SEPARACION_MAXIMA * (importante ? 1 : 0.5);
    const recorrido = cae ? Math.min(avance, 0.45 + caida * 0.12) : avance;
    ctx.globalAlpha = (importante ? 1 : 0.55) * (1 - caida);
    ctx.fillStyle = TONOS[envio.de === 'ana' ? 'cobre' : 'petroleo'];
    ctx.beginPath();
    ctx.arc(
      ...situar(envio.de === 'ana' ? recorrido : 1 - recorrido, carril * Math.sin(Math.PI * avance) + caida ** 2 * 60),
      importante ? 5 : 2.5, 0, Math.PI * 2,
    );
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
