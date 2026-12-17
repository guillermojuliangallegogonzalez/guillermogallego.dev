import type { Tramo } from './errores';
import type { Tipo, Valor } from './valores';

export type OperadorComparacion = '=' | '<>' | '<' | '<=' | '>' | '>=';
export type OperadorAritmetico = '+' | '-' | '*' | '/' | '%' | '||';
export type NombreAgregado = 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';

export interface Literal { clase: 'literal'; valor: Valor; tramo: Tramo }
export interface Columna { clase: 'columna'; tabla: string | null; nombre: string; tramo: Tramo }
export interface Negacion { clase: 'no'; operando: Expresion; tramo: Tramo }
export interface CambioSigno { clase: 'menos'; operando: Expresion; tramo: Tramo }
export interface Logica { clase: 'logica'; operador: 'AND' | 'OR'; izquierda: Expresion; derecha: Expresion; tramo: Tramo }
export interface Comparacion { clase: 'comparacion'; operador: OperadorComparacion; izquierda: Expresion; derecha: Expresion; tramo: Tramo }
export interface Aritmetica { clase: 'aritmetica'; operador: OperadorAritmetico; izquierda: Expresion; derecha: Expresion; tramo: Tramo }
export interface Entre { clase: 'entre'; operando: Expresion; desde: Expresion; hasta: Expresion; tramo: Tramo }
export interface En { clase: 'en'; operando: Expresion; lista: Expresion[]; tramo: Tramo }
export interface Como { clase: 'como'; operando: Expresion; patron: Expresion; tramo: Tramo }
export interface EsNulo { clase: 'esNulo'; operando: Expresion; tramo: Tramo }
/** `argumento` es null solo en COUNT(*). */
export interface Agregado { clase: 'agregado'; funcion: NombreAgregado; argumento: Expresion | null; distintos: boolean; tramo: Tramo }

/** Las formas negadas (NOT IN, NOT LIKE, IS NOT NULL…) se guardan como `no` sobre la afirmativa. */
export type Expresion =
  | Literal | Columna | Negacion | CambioSigno | Logica | Comparacion | Aritmetica
  | Entre | En | Como | EsNulo | Agregado;

export interface Nombre { texto: string; tramo: Tramo }
export interface TablaCitada { nombre: Nombre; alias: string }

export type Seleccion =
  | { clase: 'todo'; tabla: Nombre | null; tramo: Tramo }
  | { clase: 'expresion'; expresion: Expresion; alias: string | null };

export interface Orden { expresion: Expresion; descendente: boolean }

export interface Select {
  clase: 'select';
  distintos: boolean;
  seleccion: Seleccion[];
  tablas: TablaCitada[];
  /** Condiciones de los ON. Al ser todos INNER, equivalen a condiciones del WHERE. */
  uniones: Expresion[];
  donde: Expresion | null;
  grupos: Expresion[];
  teniendo: Expresion | null;
  orden: Orden[];
  limite: number | null;
  salto: number;
}

export interface Insert { clase: 'insert'; tabla: Nombre; columnas: Nombre[] | null; filas: { valores: Expresion[]; tramo: Tramo }[] }
export interface Update { clase: 'update'; tabla: Nombre; cambios: { columna: Nombre; valor: Expresion }[]; donde: Expresion | null }
export interface Delete { clase: 'delete'; tabla: Nombre; donde: Expresion | null }
export interface DefinicionColumna { nombre: Nombre; tipo: Tipo; obligatoria: boolean; clavePrimaria: boolean }
export interface CreateTable { clase: 'createTable'; tabla: Nombre; columnas: DefinicionColumna[] }
export interface CreateIndex { clase: 'createIndex'; indice: Nombre; tabla: Nombre; columna: Nombre }
export interface DropIndex { clase: 'dropIndex'; indice: Nombre }
export interface DropTable { clase: 'dropTable'; tabla: Nombre }
export interface Explain { clase: 'explain'; sentencia: Select | Update | Delete }

export type Sentencia =
  | Select | Insert | Update | Delete | CreateTable | CreateIndex | DropIndex | DropTable | Explain;
