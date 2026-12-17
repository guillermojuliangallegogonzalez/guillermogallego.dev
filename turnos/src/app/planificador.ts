import { Component, computed, inject, viewChild } from '@angular/core';
import { Ajustes } from './componentes/ajustes';
import { Cuadricula } from './componentes/cuadricula';
import { CurvaCoste } from './componentes/curva-coste';
import { Diagnostico } from './componentes/diagnostico';
import { PanelCasilla } from './componentes/panel-casilla';
import { Resumen } from './componentes/resumen';
import { Estado } from './estado/estado';

const decimal = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const entero = new Intl.NumberFormat('es-ES');

/** Componente raíz: coloca las piezas y coordina el foco entre la cuadrícula y el panel. */
@Component({
  selector: 'tn-planificador',
  imports: [Ajustes, Cuadricula, CurvaCoste, Diagnostico, PanelCasilla, Resumen],
  templateUrl: './planificador.html',
  styleUrl: './planificador.css',
})
export class Planificador {
  protected readonly estado = inject(Estado);
  protected readonly cuadricula = viewChild.required(Cuadricula);
  private readonly panel = viewChild.required(PanelCasilla);

  protected readonly situacion = computed(() => {
    if (this.estado.ocupado()) return 'Probando cambios y quedándose con lo que mejora.';
    const resultado = this.estado.resultado();
    const cifras =
      resultado &&
      `${entero.format(resultado.cambios)} cambios probados en ${decimal.format(resultado.segundos)} s.`;
    switch (resultado?.tipo) {
      case 'completo':
        return `Cuadrado: ${cifras}`;
      case 'con-fallos':
        return `Es lo mejor que ha encontrado: ${cifras}`;
      case 'detenido':
        return `Detenido. Te quedas con lo mejor hasta ahora: ${cifras}`;
      case 'error':
        return 'El motor no ha podido arrancar. Recarga la página para volver a intentarlo.';
      default:
        return this.estado.incumplimientos().length > 0
          ? 'Pulsa «Cuadrar turnos» y el motor lo reorganiza. También puedes cambiar casillas a mano.'
          : 'Se cumplen todas las reglas duras.';
    }
  });

  protected pulsarPrincipal(): void {
    if (this.estado.ocupado()) this.estado.detener();
    else void this.estado.cuadrar(matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  protected cerrarPanel(): void {
    this.estado.panelAbierto.set(false);
    this.cuadricula().enfocarActiva();
  }

  protected editar(): void {
    this.panel().enfocar();
  }
}
