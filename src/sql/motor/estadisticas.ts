import { paginaDe } from './almacen';
import type { Limite, Rango } from './arbol-b';
import type { Indice, Tabla } from './tabla';
import { comparar, type Valor } from './valores';

const MUESTRA = 2000;

/** Lo que el planificador sabe de una columna sin volver a mirar la tabla. */
export interface EstadisticaColumna {
  distintos: number;
  fraccionNulos: number;
  /** Muestra ordenada de valores no nulos. La fracción que cae en un rango estima su selectividad. */
  muestra: Valor[];
}

export interface EstadisticaIndice {
  hojas: number;
  /**
   * Saltos de página al leer la tabla en el orden del índice (el «clustering
   * factor» de Oracle). Cerca del número de páginas: filas vecinas en el índice
   * viven juntas. Cerca del número de filas: están desperdigadas.
   */
  agrupamiento: number;
}

export interface Estadisticas {
  filas: number;
  columnas: EstadisticaColumna[];
  indices: Map<string, EstadisticaIndice>;
}

export function calcularEstadisticas(tabla: Tabla): Estadisticas {
  const filas = tabla.almacen.filas;
  const salto = Math.max(1, Math.floor(filas / MUESTRA));
  const distintos = tabla.columnas.map(() => new Set<Valor>());
  const nulos = tabla.columnas.map(() => 0);
  const muestras: Valor[][] = tabla.columnas.map(() => []);
  let n = 0;
  for (const [, fila] of tabla.almacen.todas()) {
    const muestrear = n++ % salto === 0;
    for (let c = 0; c < fila.length; c++) {
      const valor = fila[c]!;
      if (valor === null) {
        nulos[c]!++;
        continue;
      }
      distintos[c]!.add(valor);
      if (muestrear) muestras[c]!.push(valor);
    }
  }
  return {
    filas,
    columnas: tabla.columnas.map((_, c) => ({
      distintos: distintos[c]!.size,
      fraccionNulos: filas ? nulos[c]! / filas : 0,
      muestra: muestras[c]!.sort(comparar),
    })),
    indices: new Map([...tabla.indices].map(([nombre, indice]) => [nombre, calcularIndice(indice)])),
  };
}

export function calcularIndice({ arbol }: Indice): EstadisticaIndice {
  const hojas = new Set<number>();
  let agrupamiento = 0;
  let anterior = -1;
  const recorrido = arbol.recorrer({ desde: null, hasta: null }, (nodo) => {
    if (nodo.esHoja) hojas.add(nodo.id);
  });
  for (const rid of recorrido) {
    if (paginaDe(rid) !== anterior) {
      agrupamiento++;
      anterior = paginaDe(rid);
    }
  }
  return { hojas: hojas.size, agrupamiento };
}

/** Fracción de filas con `columna = un valor`, suponiendo reparto uniforme entre los distintos. */
export function fraccionIgual(columna: EstadisticaColumna): number {
  return columna.distintos ? (1 - columna.fraccionNulos) / columna.distintos : 0;
}

export function fraccionRango(columna: EstadisticaColumna, { desde, hasta }: Rango): number {
  const { muestra } = columna;
  if (muestra.length === 0) return 0;
  const inicio = desde ? posicion(muestra, desde, !desde.incluido) : 0;
  const fin = hasta ? posicion(muestra, hasta, hasta.incluido) : muestra.length;
  // Medio elemento de la muestra como mínimo: que no haya caído ninguno no significa que no existan.
  return (Math.max(fin - inicio, 0.5) / muestra.length) * (1 - columna.fraccionNulos);
}

/** Cuántos elementos quedan por debajo del límite (contando los iguales si `pasarIguales`). */
function posicion(muestra: readonly Valor[], { valor }: Limite, pasarIguales: boolean): number {
  let bajo = 0;
  let alto = muestra.length;
  while (bajo < alto) {
    const medio = (bajo + alto) >> 1;
    const orden = comparar(muestra[medio]!, valor);
    if (orden < 0 || (orden === 0 && pasarIguales)) bajo = medio + 1;
    else alto = medio;
  }
  return bajo;
}
