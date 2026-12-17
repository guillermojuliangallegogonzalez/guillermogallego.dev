import type { Id, Operacion } from '../crdt/operaciones';
import { analizar, filtrarOperaciones } from '../crdt/serie';
import type { Version } from '../crdt/version';

/** Dónde tiene alguien el cursor y qué está arrastrando. Es pasajero: no se guarda ni se reenvía. */
export interface Presencia {
  /** Crece con cada aviso, para descartar los que lleguen tarde. */
  turno: number;
  /** null cuando el cursor sale de la pizarra. */
  cursor: readonly [x: number, y: number] | null;
  arrastre: { objeto: Id; x: number; y: number } | null;
}

export type Mensaje =
  | { tipo: 'cambios'; ops: Operacion[] }
  /** «Esto es lo que tengo». Con `pide`, además: «contéstame con lo que tienes tú». */
  | { tipo: 'resumen'; version: Version; pide: boolean }
  | { tipo: 'presencia'; presencia: Presencia };

export const codificar = (mensaje: Mensaje): string => JSON.stringify(mensaje);

/** Lee un mensaje; devuelve null si no se entiende. */
export function descodificar(texto: string): Mensaje | null {
  const dato = analizar(texto) as Partial<Record<string, unknown>> | null;
  switch (dato?.tipo) {
    case 'cambios':
      return { tipo: 'cambios', ops: filtrarOperaciones(dato.ops) };
    case 'resumen':
      return esVersion(dato.version) ? { tipo: 'resumen', version: dato.version, pide: dato.pide === true } : null;
    case 'presencia':
      return { tipo: 'presencia', presencia: dato.presencia as Presencia };
    default:
      return null;
  }
}

const esVersion = (d: unknown): d is Version =>
  typeof d === 'object' && d !== null && Object.values(d).every((n) => Number.isSafeInteger(n));
