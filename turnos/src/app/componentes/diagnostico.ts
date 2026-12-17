import { Component, computed, inject, output } from '@angular/core';
import { Casilla, Estado } from '../estado/estado';
import { explicarImposibilidad, explicarIncumplimiento } from '../motor/explicar';
import { Incumplimiento } from '../motor/revisar';
import { LIBRE } from '../motor/tipos';

/** Todo lo que falla, en frases, y las pruebas de que algo no tiene solución. */
@Component({
  selector: 'tn-diagnostico',
  templateUrl: './diagnostico.html',
  styleUrl: './diagnostico.css',
})
export class Diagnostico {
  protected readonly estado = inject(Estado);

  readonly irA = output<Casilla>();

  protected readonly imposibles = computed(() =>
    this.estado.imposibles().map((i) => explicarImposibilidad(this.estado.problema(), i)),
  );

  protected readonly fallos = computed(() =>
    this.estado.incumplimientos().map((i) => ({
      texto: explicarIncumplimiento(this.estado.problema(), i),
      casilla: this.casillaDe(i),
    })),
  );

  /** El motor ha terminado con fallos y no hay prueba de que sean inevitables. */
  protected readonly sinPrueba = computed(
    () => this.estado.resultado()?.tipo === 'con-fallos' && this.imposibles().length === 0,
  );

  private casillaDe(i: Incumplimiento): Casilla {
    if (i.regla === 'cobertura')
      return { fila: this.estado.personas.length + i.turno - 1, dia: i.dia };
    if (i.regla !== 'maximo') return { fila: i.persona, dia: i.dia };
    const desde = i.persona * this.estado.dias.length;
    return {
      fila: i.persona,
      dia: this.estado
        .cuadrante()
        .subarray(desde)
        .findIndex((turno) => turno !== LIBRE),
    };
  }
}
