import type { Acotacion } from './acotacion';
import type { EstadisticaColumna } from './estadisticas';
import { fraccionIgual, fraccionRango } from './estadisticas';
import type { Indice, Tabla } from './tabla';

/** La unidad de coste es una página leída. Procesar una fila en memoria cuesta una centésima. */
export const COSTE_FILA = 0.01;

export function costeTabla(tabla: Tabla): number {
  return tabla.almacen.totalPaginas + tabla.almacen.filas * COSTE_FILA;
}

export function fraccionAcotacion(columna: EstadisticaColumna, acotacion: Acotacion): number {
  if (acotacion.clase === 'rango') return fraccionRango(columna, acotacion.rango);
  return Math.min(1, acotacion.valores.length * fraccionIgual(columna));
}

/**
 * Coste de buscar por índice: bajar una vez por cada búsqueda, leer las hojas
 * que ocupe el resultado y después las páginas de la tabla donde estén las filas.
 */
export function costeIndice(tabla: Tabla, indice: Indice, busquedas: number, fraccion: number): number {
  if (busquedas === 0) return 0;
  const { hojas, agrupamiento } = tabla.estadisticas().indices.get(indice.nombre)!;
  const filas = tabla.almacen.filas * fraccion;
  const hojasLeidas = Math.max(busquedas, hojas * fraccion);
  return busquedas * (indice.arbol.altura - 1) + hojasLeidas
    + paginasDistintas(tabla, filas, agrupamiento * fraccion) + filas * COSTE_FILA;
}

/**
 * Páginas que hay que leer para reunir unas filas. La fórmula de Cárdenas supone
 * que están repartidas al azar; si el agrupamiento del índice promete menos
 * saltos, se usa ese dato.
 */
function paginasDistintas(tabla: Tabla, filas: number, saltos: number): number {
  const paginas = tabla.almacen.totalPaginas;
  if (paginas === 0 || filas === 0) return 0;
  const alAzar = paginas * (1 - (1 - 1 / paginas) ** filas);
  return Math.min(alAzar, saltos + 1);
}
