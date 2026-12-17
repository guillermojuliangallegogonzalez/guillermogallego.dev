import { Component, computed, ElementRef, inject, output, viewChildren } from '@angular/core';
import { Estado } from '../estado/estado';
import { nombreDia, NOMBRE_TURNO } from '../motor/explicar';
import { LIBRE, SIN_FIJAR, Turno, TurnoTrabajado } from '../motor/tipos';
import { LETRA } from './cuadricula';

/** Detalle de la casilla activa: cambiar el turno, fijarlo, marcar ausencia y ver qué incumple. */
@Component({
  selector: 'tn-panel-casilla',
  templateUrl: './panel-casilla.html',
  styleUrl: './panel-casilla.css',
  host: { '(keydown.escape)': 'cerrar.emit()' },
})
export class PanelCasilla {
  protected readonly estado = inject(Estado);
  private readonly botones = viewChildren<ElementRef<HTMLButtonElement>>('boton');

  readonly cerrar = output<void>();

  protected readonly dia = computed(() =>
    nombreDia(this.estado.problema(), this.estado.activa().dia),
  );

  protected readonly persona = computed(() => this.estado.personas[this.estado.activa().fila]);

  protected readonly fijado = computed(() => {
    const celda = this.estado.celdaActiva();
    return celda !== null && this.estado.problema().fijados[celda] !== SIN_FIJAR;
  });

  protected readonly ausente = computed(() => {
    const celda = this.estado.celdaActiva();
    return celda !== null && this.estado.problema().ausencias[celda] === 1;
  });

  protected readonly titulo = computed(() => {
    const persona = this.persona();
    if (persona) return persona.nombre;
    const turno = (this.estado.activa().fila - this.estado.personas.length + 1) as TurnoTrabajado;
    return `Turno de ${NOMBRE_TURNO[turno]}`;
  });

  protected readonly opciones = computed(() =>
    this.estado.alternativas().map(({ turno, elegido, diferencia }) => ({
      turno,
      elegido,
      letra: LETRA[turno],
      nombre: NOMBRE_TURNO[turno],
      efecto: elegido
        ? 'ahora'
        : diferencia === 0
          ? 'igual'
          : diferencia < 0
            ? `arregla ${-diferencia}`
            : `rompe ${diferencia}`,
    })),
  );

  /** Lo que ha pedido esta persona y afecta a la casilla. Se puede incumplir, pero cuesta. */
  protected readonly peticion = computed(() => {
    const persona = this.persona();
    const celda = this.estado.celdaActiva();
    if (!persona || celda === null) return '';
    const turno = this.estado.cuadrante()[celda] as Turno;
    if (turno === LIBRE) return '';
    const enPlural = { 1: 'mañanas', 2: 'tardes', 3: 'noches' }[turno];
    const frases = [
      persona.pideLibrar.includes(this.estado.activa().dia) ? 'ha pedido librar este día' : '',
      persona.evita.includes(turno) ? `prefiere no hacer ${enPlural}` : '',
    ].filter(Boolean);
    return frases.length
      ? `Además, ${frases.join(' y ')}. Es una petición, no una regla dura.`
      : '';
  });

  enfocar(): void {
    const botones = this.botones().map((b) => b.nativeElement);
    (botones.find((b) => b.getAttribute('aria-pressed') === 'true') ?? botones[0])?.focus();
  }
}
