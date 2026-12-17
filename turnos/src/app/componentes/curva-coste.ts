import { Component, computed, input, signal } from '@angular/core';
import { PuntoDeCurva } from '../estado/estado';

const ANCHO = 100;
const ALTO = 100;
const numero = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const compacto = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 });

/** Coste durante la búsqueda, en escala logarítmica porque va de miles a decenas. */
@Component({
  selector: 'tn-curva-coste',
  templateUrl: './curva-coste.html',
  styleUrl: './curva-coste.css',
})
export class CurvaCoste {
  readonly puntos = input.required<readonly PuntoDeCurva[]>();
  /** Parte de la búsqueda completada, de 0 a 1. Fija la anchura del eje desde el principio. */
  readonly avance = input.required<number>();

  private readonly senalado = signal<number | null>(null);

  private readonly escala = computed(() => {
    const puntos = this.puntos();
    const valores = puntos.flatMap((p) => [p.coste, p.mejor]);
    const desde = Math.floor(log(Math.min(...valores)));
    const hasta = Math.max(desde + 1, Math.ceil(log(Math.max(...valores))));
    const total = puntos.at(-1)!.iteracion / (this.avance() || 1) || 1;
    return {
      desde,
      hasta,
      x: (iteracion: number) => (iteracion / total) * ANCHO,
      y: (coste: number) => ALTO * (1 - (log(coste) - desde) / (hasta - desde)),
    };
  });

  protected readonly lineas = computed(() => {
    const { x, y } = this.escala();
    const trazo = (valor: (p: PuntoDeCurva) => number) =>
      this.puntos()
        .map((p) => `${x(p.iteracion).toFixed(2)},${y(valor(p)).toFixed(2)}`)
        .join(' ');
    return { probando: trazo((p) => p.coste), mejor: trazo((p) => p.mejor) };
  });

  protected readonly marcas = computed(() => {
    const { desde, hasta } = this.escala();
    return Array.from({ length: hasta - desde + 1 }, (_, i) => ({
      posicion: ALTO * (1 - i / (hasta - desde)),
      texto: compacto.format(10 ** (desde + i)),
    }));
  });

  protected readonly lectura = computed(() => {
    const punto =
      this.puntos()[this.senalado() ?? this.puntos().length - 1] ?? this.puntos().at(-1)!;
    return {
      x: this.senalado() === null ? null : this.escala().x(punto.iteracion),
      texto: `${compacto.format(punto.iteracion)} cambios: mejor ${numero.format(punto.mejor)}, probando ${numero.format(punto.coste)}`,
    };
  });

  protected senalar(evento: PointerEvent): void {
    const caja = (evento.currentTarget as Element).getBoundingClientRect();
    const parte = (evento.clientX - caja.left) / caja.width;
    const ultimo = this.puntos().length - 1;
    const indice = Math.round((parte / (this.avance() || 1)) * ultimo);
    this.senalado.set(Math.min(Math.max(indice, 0), ultimo));
  }

  protected soltar(): void {
    this.senalado.set(null);
  }
}

/** Logaritmo que admite el coste 0. */
function log(coste: number): number {
  return Math.log10(Math.max(1, coste));
}
