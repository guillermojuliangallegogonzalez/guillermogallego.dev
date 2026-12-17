import type { Sello } from './sello';

/** Identificador de una operación, `réplica:número`. Un objeto se llama como la operación que lo creó. */
export type Id = string;

export const COLORES = ['cobre', 'petroleo', 'hueso'] as const;
export type Color = (typeof COLORES)[number];
export type Forma = 'trazo' | 'nota';

/** Propiedades que se pueden cambiar; cada una es un registro independiente. */
export interface Propiedades {
  /** x e y van juntas: separadas, una fusión podría mezclar la x de Ana con la y de Leo. */
  posicion: readonly [x: number, y: number];
  color: Color;
  texto: string;
  /** Orden de apilado. Si dos objetos empatan, decide su identificador. */
  capa: number;
}
export type Propiedad = keyof Propiedades;

type Poner = { [P in Propiedad]: { tipo: 'poner'; objeto: Id; prop: P; valor: Propiedades[P] } }[Propiedad];

export type Accion =
  | { tipo: 'crear'; forma: Forma; props: Propiedades }
  /** Alarga un trazo. Los puntos van en plano, de tres en tres: x, y, grosor. */
  | { tipo: 'puntos'; objeto: Id; puntos: readonly number[] }
  | Poner
  /** Pone o retira la lápida que esta réplica tiene sobre un objeto. */
  | { tipo: 'lapida'; objeto: Id; puesta: boolean };

export type Operacion = Sello & {
  /** Número correlativo dentro de su réplica: 1, 2, 3… sin huecos. */
  readonly sec: number;
} & Accion;

export const idDe = (op: { replica: string; sec: number }): Id => `${op.replica}:${op.sec}`;

/** Descompone `ana-x1:12` en réplica y número. */
export function leerId(id: Id): { replica: string; sec: number } {
  const corte = id.lastIndexOf(':');
  return { replica: id.slice(0, corte), sec: Number(id.slice(corte + 1)) };
}
