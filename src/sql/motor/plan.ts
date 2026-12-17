import type { Agregado } from './ast';
import type { Rango } from './arbol-b';
import type { Medida } from './almacen';
import type { Evaluador, Tupla } from './expresiones';
import type { Indice, Tabla } from './tabla';
import type { Logico } from './valores';

export type Condicion = (tupla: Tupla) => Logico;

interface Comun {
  titulo: string;
  /** Explicaciones cortas para quien lee el plan. */
  detalles: string[];
  filasEstimadas: number;
  /** Coste acumulado, en páginas leídas más una centésima por fila procesada. */
  coste: number;
  hijos: Nodo[];
  medida: Medida;
}

/** Otra forma de leer la misma tabla que el planificador valoró y descartó. */
export interface Alternativa {
  /** null es el recorrido completo. */
  indice: string | null;
  coste: number;
}

interface Acceso extends Comun {
  tabla: Tabla;
  /** Hueco de la tupla que rellena. */
  posicion: number;
  filtro: Condicion | null;
  alternativas: Alternativa[];
}

export interface NodoTabla extends Acceso { tipo: 'tabla' }

export interface NodoIndice extends Acceso {
  tipo: 'indice';
  indice: Indice;
  /** Rangos conocidos al planificar, o una clave que aporta cada fila de la otra tabla. */
  busqueda: { clase: 'rangos'; rangos: Rango[] } | { clase: 'sonda'; clave: Evaluador };
}

export type NodoAcceso = NodoTabla | NodoIndice;

/** hijos: [filas externas, NodoIndice que se consulta una vez por cada una]. */
export interface NodoBucleIndice extends Comun { tipo: 'bucleIndice'; filtro: Condicion | null }
/** hijos: [lado que se recorre, lado con el que se construye la tabla hash]. */
export interface NodoHash extends Comun { tipo: 'hash'; clavesSonda: Evaluador[]; clavesTabla: Evaluador[]; filtro: Condicion | null }
/** hijos: [filas externas, filas internas que se guardan en memoria]. */
export interface NodoBucle extends Comun { tipo: 'bucle'; filtro: Condicion | null }
export interface NodoAgrupar extends Comun {
  tipo: 'agrupar';
  claves: Evaluador[];
  agregados: { funcion: Agregado['funcion']; distintos: boolean; argumento: Evaluador | null }[];
}
export interface NodoFiltro extends Comun { tipo: 'filtro'; filtro: Condicion }
export interface NodoOrdenar extends Comun { tipo: 'ordenar'; criterios: { evaluar: Evaluador; descendente: boolean }[] }
export interface NodoProyectar extends Comun { tipo: 'proyectar'; columnas: Evaluador[] }
export interface NodoDistintos extends Comun { tipo: 'distintos' }
export interface NodoLimitar extends Comun { tipo: 'limitar'; limite: number | null; salto: number }
/** UPDATE o DELETE sobre las filas que entrega su hijo. */
export interface NodoModificar extends Comun { tipo: 'modificar' }

export type Nodo =
  | NodoAcceso | NodoBucleIndice | NodoHash | NodoBucle | NodoAgrupar | NodoFiltro
  | NodoOrdenar | NodoProyectar | NodoDistintos | NodoLimitar | NodoModificar;

/** Todos los nodos, el propio primero. */
export function recorrerPlan(nodo: Nodo): Nodo[] {
  return [nodo, ...nodo.hijos.flatMap(recorrerPlan)];
}

/** El plan como líneas de texto, para el resultado de EXPLAIN. */
export function describirPlan(nodo: Nodo, nivel = 0): string[] {
  const sangria = nivel ? `${'   '.repeat(nivel - 1)}└─ ` : '';
  const cifras = `filas≈${Math.round(nodo.filasEstimadas)} coste≈${nodo.coste.toFixed(1)}`;
  const detalles = nodo.detalles.map((d) => `${'   '.repeat(nivel)}   ${d}`);
  return [`${sangria}${nodo.titulo} (${cifras})`, ...detalles, ...nodo.hijos.flatMap((h) => describirPlan(h, nivel + 1))];
}
