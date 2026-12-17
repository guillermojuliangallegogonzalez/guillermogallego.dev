/**
 * Modelo del problema. Todo son datos planos para poder mandarlos al Web Worker
 * con el clonado estructurado, sin convertir nada.
 */

/** Lo que hace una persona un día. Los números caben en un Uint8Array. */
export const LIBRE = 0;
export const MANANA = 1;
export const TARDE = 2;
export const NOCHE = 3;

export type Turno = typeof LIBRE | typeof MANANA | typeof TARDE | typeof NOCHE;
export type TurnoTrabajado = Exclude<Turno, typeof LIBRE>;

export const TURNOS: readonly Turno[] = [LIBRE, MANANA, TARDE, NOCHE];
export const TURNOS_TRABAJADOS: readonly TurnoTrabajado[] = [MANANA, TARDE, NOCHE];

/** Valor de `fijados` cuando la celda no está fijada. */
export const SIN_FIJAR = -1;

export interface Persona {
  readonly nombre: string;
  /** Máximo de turnos que puede hacer en el periodo. */
  readonly maxTurnos: number;
  /** Turnos que preferiría no hacer. */
  readonly evita: readonly TurnoTrabajado[];
  /** Días (índices) que ha pedido librar. Es una petición, no una ausencia. */
  readonly pideLibrar: readonly number[];
}

export interface Dia {
  /** Fecha en formato ISO, sin hora. */
  readonly fecha: string;
  readonly finde: boolean;
  /** Personas necesarias, indexadas por turno. La posición de LIBRE no se usa. */
  readonly demanda: readonly [0, number, number, number];
}

/** Importancia de cada regla blanda, de 0 (da igual) a 10. */
export interface Pesos {
  readonly preferencias: number;
  readonly noches: number;
  readonly findes: number;
  readonly libresSueltos: number;
}

export interface Problema {
  readonly personas: readonly Persona[];
  readonly dias: readonly Dia[];
  readonly maxSeguidos: number;
  readonly pesos: Pesos;
  /** Un 1 por celda en la que la persona no está disponible. */
  readonly ausencias: Uint8Array;
  /** Turno fijado a mano por celda, o SIN_FIJAR. */
  readonly fijados: Int8Array;
}

/** Un turno por celda; la celda de la persona p y el día d es `p * dias + d`. */
export type Cuadrante = Uint8Array;

/** Recuento de cada regla. Siempre enteros: así la suma incremental no acumula error. */
export interface Desglose {
  /** Puestos sin cubrir. */
  faltan: number;
  /** Parejas de días con menos descanso del mínimo. */
  descanso: number;
  /** Días trabajados por encima del máximo seguido. */
  seguidos: number;
  /** Turnos por encima del máximo de cada persona. */
  exceso: number;
  /** Turnos puestos a alguien ausente. */
  ausentes: number;

  /** Personas por encima de las necesarias. */
  sobran: number;
  /** Peticiones personales no atendidas, ya ponderadas. */
  preferencias: number;
  /** Suma de cuadrados de noches por persona, menos la mínima posible. */
  noches: number;
  /** Igual que `noches`, con los turnos de fin de semana. */
  findes: number;
  /** Días libres entre dos días trabajados. */
  libresSueltos: number;
}

/** Horario de cada turno en horas; la noche termina al día siguiente (24 + 8). */
export const HORARIO: Record<TurnoTrabajado, { readonly entra: number; readonly sale: number }> = {
  [MANANA]: { entra: 8, sale: 15 },
  [TARDE]: { entra: 15, sale: 22 },
  [NOCHE]: { entra: 22, sale: 32 },
};

export const DESCANSO_MINIMO = 12;

/** Horas libres entre el turno de un día y el del siguiente. */
export function horasDeDescanso(hoy: TurnoTrabajado, manana: TurnoTrabajado): number {
  return 24 + HORARIO[manana].entra - HORARIO[hoy].sale;
}

/** Si un día se hace `hoy` y al siguiente `manana`, ¿se respeta el descanso? */
export function respetaDescanso(hoy: Turno, manana: Turno): boolean {
  return hoy === LIBRE || manana === LIBRE || horasDeDescanso(hoy, manana) >= DESCANSO_MINIMO;
}
