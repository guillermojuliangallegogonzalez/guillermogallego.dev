import { Component, computed, ElementRef, inject, output, viewChild } from '@angular/core';
import { Estado } from '../estado/estado';
import { nombreDia, NOMBRE_TURNO } from '../motor/explicar';
import { coberturaDelDia } from '../motor/coste';
import { LIBRE, MANANA, NOCHE, SIN_FIJAR, TARDE, Turno, TURNOS_TRABAJADOS } from '../motor/tipos';

export const LETRA: Record<Turno, string> = {
  [LIBRE]: 'L',
  [MANANA]: 'M',
  [TARDE]: 'T',
  [NOCHE]: 'N',
};
const CLASE: Record<Turno, string> = {
  [LIBRE]: 'libre',
  [MANANA]: 'manana',
  [TARDE]: 'tarde',
  [NOCHE]: 'noche',
};
const TURNO_POR_TECLA: Record<string, Turno | undefined> = {
  l: LIBRE,
  m: MANANA,
  t: TARDE,
  n: NOCHE,
  delete: LIBRE,
  backspace: LIBRE,
};

const diaCorto = new Intl.DateTimeFormat('es-ES', { weekday: 'short', timeZone: 'UTC' });

/**
 * Cuadrícula de personas por días con el patrón ARIA `grid`: una sola parada de tabulador
 * y flechas para moverse. Las tres últimas filas son la cobertura de cada turno.
 */
@Component({
  selector: 'tn-cuadricula',
  templateUrl: './cuadricula.html',
  styleUrl: './cuadricula.css',
})
export class Cuadricula {
  protected readonly estado = inject(Estado);
  private readonly tabla = viewChild.required<ElementRef<HTMLTableElement>>('tabla');

  /** Se pide pasar el foco a los botones del panel. */
  readonly editar = output<void>();

  protected readonly dias = this.estado.dias.map(({ fecha, finde }, dia) => ({
    finde,
    corto: diaCorto.format(new Date(fecha)),
    numero: Number(fecha.slice(-2)),
    largo: nombreDia(this.estado.problema(), dia),
  }));

  protected readonly filas = computed(() => {
    const cuadrante = this.estado.cuadrante();
    const { fijados, ausencias } = this.estado.problema();
    const conFallo = this.estado.celdasConFallo();
    const pasadas = new Set(
      this.estado.incumplimientos().flatMap((i) => (i.regla === 'maximo' ? [i.persona] : [])),
    );

    return this.estado.personas.map(({ nombre }, persona) => ({
      nombre,
      pasada: pasadas.has(persona),
      celdas: this.estado.dias.map((_, dia) => {
        const indice = persona * this.estado.dias.length + dia;
        const turno = cuadrante[indice] as Turno;
        const ausente = ausencias[indice] === 1 && turno === LIBRE;
        const fijado = fijados[indice] !== SIN_FIJAR;
        const fallo = conFallo.has(indice);
        return {
          indice,
          fijado,
          fallo,
          clase: ausente ? 'ausente' : CLASE[turno],
          letra: ausente ? 'A' : LETRA[turno],
          etiqueta: [
            ausente ? 'ausente' : NOMBRE_TURNO[turno],
            fijado ? 'fijado' : '',
            fallo ? 'incumple una regla' : '',
          ]
            .filter(Boolean)
            .join(', '),
        };
      }),
    }));
  });

  protected readonly coberturas = computed(() => {
    const cuadrante = this.estado.cuadrante();
    const recuentos = this.estado.dias.map((_, dia) =>
      coberturaDelDia(this.estado.problema(), cuadrante, dia),
    );
    return TURNOS_TRABAJADOS.map((turno) => ({
      turno,
      nombre: NOMBRE_TURNO[turno],
      puestos: this.estado.dias.map(({ demanda }, dia) => ({
        hay: recuentos[dia][turno],
        hacenFalta: demanda[turno],
      })),
    }));
  });

  protected esActiva(fila: number, dia: number): boolean {
    const activa = this.estado.activa();
    return activa.fila === fila && activa.dia === dia;
  }

  protected pulsar(evento: Event): void {
    const casilla = (evento.target as Element).closest<HTMLElement>('td');
    if (!casilla) return;
    this.estado.activa.set({
      fila: Number(casilla.dataset['fila']),
      dia: Number(casilla.dataset['dia']),
    });
    this.estado.panelAbierto.set(true);
    // En el móvil el panel ocupa el borde inferior: el margen de scroll deja la casilla a la vista
    casilla.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  protected teclear(evento: KeyboardEvent): void {
    if (evento.altKey) return;
    const conControl = evento.ctrlKey || evento.metaKey;
    const tecla = evento.key.toLowerCase();

    if (conControl && tecla === 'z' && !evento.shiftKey) {
      this.estado.deshacer();
    } else if (tecla === 'escape') {
      this.estado.panelAbierto.set(false);
    } else if (!this.mover(tecla, conControl) && (conControl || !this.modificar(tecla))) {
      return;
    }
    evento.preventDefault();
  }

  private mover(tecla: string, conControl: boolean): boolean {
    const { fila, dia } = this.estado.activa();
    const ultimaFila = this.estado.personas.length + TURNOS_TRABAJADOS.length - 1;
    const ultimoDia = this.estado.dias.length - 1;
    const destinos: Record<string, readonly [number, number] | undefined> = {
      arrowup: [conControl ? 0 : fila - 1, dia],
      arrowdown: [conControl ? ultimaFila : fila + 1, dia],
      arrowleft: [fila, conControl ? 0 : dia - 1],
      arrowright: [fila, conControl ? ultimoDia : dia + 1],
      home: [conControl ? 0 : fila, 0],
      end: [conControl ? ultimaFila : fila, ultimoDia],
      pageup: [fila - 5, dia],
      pagedown: [fila + 5, dia],
    };
    const destino = destinos[tecla];
    if (!destino) return false;
    this.irA(
      Math.min(Math.max(destino[0], 0), ultimaFila),
      Math.min(Math.max(destino[1], 0), ultimoDia),
    );
    return true;
  }

  private modificar(tecla: string): boolean {
    const celda = this.estado.celdaActiva();
    if (tecla === 'enter' || tecla === ' ') {
      this.estado.panelAbierto.set(true);
      this.editar.emit();
      return true;
    }
    if (celda === null) return false;
    const turno = TURNO_POR_TECLA[tecla];
    if (turno !== undefined) this.estado.poner(celda, turno);
    else if (tecla === 'f') this.estado.alternarFijado(celda);
    else if (tecla === 'a') this.estado.alternarAusencia(celda);
    else return false;
    return true;
  }

  /** Activa una casilla, abre su panel y le da el foco. */
  irA(fila: number, dia: number): void {
    this.estado.activa.set({ fila, dia });
    this.estado.panelAbierto.set(true);
    this.enfocarActiva();
  }

  /** El índice de tabulador cambia en el siguiente renderizado, pero el foco no depende de él. */
  enfocarActiva(): void {
    const { fila, dia } = this.estado.activa();
    this.tabla()
      .nativeElement.querySelector<HTMLElement>(`td[data-fila="${fila}"][data-dia="${dia}"]`)
      ?.focus();
  }
}
