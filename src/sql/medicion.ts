import type { BaseDatos, Resultado } from './motor/base-datos';
import { recorrerPlan, type Nodo, type NodoAcceso } from './motor/plan';

/** La página comparte hilo con el motor: una consulta no puede bloquearla. */
export const MAXIMO_PASOS = 2_500_000;

export interface DefinicionIndice {
  nombre: string;
  tabla: string;
  columna: string;
}

export interface Comparacion {
  indice: DefinicionIndice;
  primario: boolean;
  /**
   * usado: el plan pasa por el índice. descartado: existe, pero el planificador
   * prefiere la tabla. quitado: ahora mismo no existe.
   */
  estado: 'usado' | 'descartado' | 'quitado';
  con: Resultado;
  sin: Resultado;
}

const accesosDe = (plan: Nodo): NodoAcceso[] =>
  recorrerPlan(plan).filter((n): n is NodoAcceso => n.tipo === 'tabla' || n.tipo === 'indice');

/**
 * Ejecuta de verdad la misma consulta con y sin el índice que más le afecta.
 * Devuelve null si ningún índice interviene. `quitados` son los que se podrían
 * volver a poner: se crean un momento para medir y se dejan como estaban.
 */
export function comparar(bd: BaseDatos, sql: string, actual: Resultado, quitados: readonly DefinicionIndice[]): Comparacion | null {
  const accesos = accesosDe(actual.plan!);
  const maximoPasos = MAXIMO_PASOS;

  // Entre un índice creado a propósito y el de la clave primaria interesa más el primero: se puede quitar.
  const usados = accesos.filter((n) => n.tipo === 'indice');
  const usado = usados.find((n) => !n.indice.primario) ?? usados[0];
  if (usado) {
    const { nombre, columna, primario } = usado.indice;
    return {
      indice: { nombre, tabla: usado.tabla.nombre, columna: usado.tabla.columnas[columna]!.nombre }, primario,
      estado: 'usado', con: actual, sin: bd.ejecutar(sql, { ignorar: new Set([nombre]), maximoPasos }),
    };
  }

  for (const indice of quitados) {
    const con = medirCreandolo(bd, sql, indice);
    if (con) return { indice, primario: false, estado: 'quitado', con, sin: actual };
  }

  for (const { tabla, alternativas } of accesos) {
    const nombre = alternativas.find((a) => a.indice !== null)?.indice;
    if (!nombre) continue;
    const { columna, primario } = tabla.indices.get(nombre)!;
    return {
      indice: { nombre, tabla: tabla.nombre, columna: tabla.columnas[columna]!.nombre }, primario,
      estado: 'descartado', con: bd.ejecutar(sql, { forzar: nombre, maximoPasos }), sin: actual,
    };
  }
  return null;
}

/** null si la consulta no tendría forma de aprovecharlo. */
function medirCreandolo(bd: BaseDatos, sql: string, { nombre, tabla, columna }: DefinicionIndice): Resultado | null {
  if (!bd.tablas.has(tabla)) return null;
  bd.ejecutar(`CREATE INDEX ${nombre} ON ${tabla} (${columna})`);
  try {
    const con = bd.ejecutar(sql, { forzar: nombre, maximoPasos: MAXIMO_PASOS });
    return accesosDe(con.plan!).some((n) => n.tipo === 'indice' && n.indice.nombre === nombre) ? con : null;
  } finally {
    bd.ejecutar(`DROP INDEX ${nombre}`);
  }
}

/** Páginas distintas de una tabla que ha tocado un plan. */
export function paginasTocadas(plan: Nodo, tabla: string): Set<number> {
  const tocadas = new Set<number>();
  for (const nodo of accesosDe(plan)) {
    if (nodo.tabla.nombre === tabla) for (const pagina of nodo.medida.tocadas) tocadas.add(pagina);
  }
  return tocadas;
}
