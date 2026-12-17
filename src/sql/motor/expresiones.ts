import type { Agregado, Columna, Expresion, OperadorAritmetico, OperadorComparacion } from './ast';
import { ErrorSql, sugerencia, type Tramo } from './errores';
import type { Tabla } from './tabla';
import { escribir } from './texto';
import { coincideLike, comparar, no, o, y, type Fila, type Logico, type Tipo, type Valor } from './valores';

/**
 * Durante la ejecución, una combinación de filas es un array con un hueco por
 * tabla del FROM. Así cada columna está siempre en el mismo sitio, sea cual sea
 * el orden en que el planificador decida unir.
 */
export type Tupla = readonly (Fila | undefined)[];
export type Evaluador = (tupla: Tupla) => Valor;

export interface Compilada {
  /** null cuando solo puede valer NULL. */
  tipo: Tipo | null;
  evaluar: Evaluador;
}

export interface TablaVisible {
  alias: string;
  tabla: Tabla;
}

/** Nombres que una expresión puede usar. */
export interface Ambito {
  tablas: readonly TablaVisible[];
  /**
   * Solo después de agrupar: expresiones ya calculadas (claves y agregados) por
   * su huella. Lo que no esté aquí ya no existe como fila suelta.
   */
  calculadas?: ReadonlyMap<string, { posicion: number; tipo: Tipo | null }>;
}

export interface ColumnaResuelta {
  tabla: number;
  columna: number;
  tipo: Tipo;
}

export function resolver(c: Columna, { tablas }: Ambito): ColumnaResuelta {
  const candidatas: ColumnaResuelta[] = [];
  tablas.forEach(({ alias, tabla }, t) => {
    if (c.tabla !== null && c.tabla !== alias) return;
    const i = tabla.columnas.findIndex((col) => col.nombre === c.nombre);
    if (i >= 0) candidatas.push({ tabla: t, columna: i, tipo: tabla.columnas[i]!.tipo });
  });
  if (candidatas.length === 1) return candidatas[0]!;
  if (candidatas.length > 1) {
    const { alias } = tablas[candidatas[0]!.tabla]!;
    throw new ErrorSql(`«${c.nombre}» está en varias tablas: escribe por ejemplo ${alias}.${c.nombre}.`, c.tramo);
  }
  const visibles = tablas.filter(({ alias }) => c.tabla === null || c.tabla === alias);
  if (visibles.length === 0) {
    const alias = tablas.map((t) => t.alias);
    throw new ErrorSql(`En esta consulta no hay ninguna tabla llamada «${c.tabla}».${sugerencia(c.tabla!, alias)}`, c.tramo);
  }
  const nombres = visibles.flatMap(({ tabla }) => tabla.columnas.map((col) => col.nombre));
  const donde = visibles.length === 1 ? ` en ${visibles[0]!.tabla.nombre}` : '';
  throw new ErrorSql(`No existe la columna «${c.nombre}»${donde}.${sugerencia(c.nombre, nombres)}`, c.tramo);
}

/** Texto que identifica a la expresión sin depender de cómo se citan las columnas. */
export function huella(e: Expresion, ambito: Ambito): string {
  return escribir(e, (c) => {
    const { tabla, columna } = resolver(c, ambito);
    return `#${tabla}.${columna}`;
  });
}

/** Comprueba tipos y convierte el árbol en una función, para no interpretarlo fila a fila. */
export function compilar(e: Expresion, ambito: Ambito): Compilada {
  if (ambito.calculadas) {
    const calculada = ambito.calculadas.get(huella(e, ambito));
    if (calculada) {
      const { posicion, tipo } = calculada;
      return { tipo, evaluar: (t) => t[0]![posicion]! };
    }
  }
  switch (e.clase) {
    case 'literal': {
      const { valor } = e;
      return { tipo: tipoDe(valor), evaluar: () => valor };
    }
    case 'columna': {
      const { tabla, columna, tipo } = resolver(e, ambito);
      if (ambito.calculadas) {
        throw new ErrorSql(`La columna ${escribir(e)} tiene que estar en el GROUP BY o dentro de un agregado como COUNT o MAX.`, e.tramo);
      }
      return { tipo, evaluar: (t) => t[tabla]![columna]! };
    }
    case 'agregado':
      throw new ErrorSql(`${e.funcion} solo puede ir en SELECT, HAVING u ORDER BY, y nunca dentro de otro agregado.`, e.tramo);
    case 'menos': {
      const operando = exigir(e.operando, ambito, esNumero, 'un número');
      return { tipo: operando.tipo, evaluar: (t) => { const v = operando.evaluar(t); return v === null ? null : -(v as number); } };
    }
    case 'no': {
      const operando = compilarCondicion(e.operando, ambito);
      return { tipo: 'BOOLEAN', evaluar: (t) => no(operando(t)) };
    }
    case 'logica': {
      const a = compilarCondicion(e.izquierda, ambito);
      const b = compilarCondicion(e.derecha, ambito);
      return {
        tipo: 'BOOLEAN',
        evaluar: e.operador === 'AND'
          ? (t) => { const va = a(t); return va === false ? false : y(va, b(t)); }
          : (t) => { const va = a(t); return va === true ? true : o(va, b(t)); },
      };
    }
    case 'comparacion': {
      const [a, b] = compatibles(e.izquierda, e.derecha, ambito);
      return { tipo: 'BOOLEAN', evaluar: comparador(e.operador, a.evaluar, b.evaluar) };
    }
    case 'entre': {
      const [valor, desde] = compatibles(e.operando, e.desde, ambito);
      const [, hasta] = compatibles(e.operando, e.hasta, ambito);
      const minimo = comparador('>=', valor.evaluar, desde.evaluar);
      const maximo = comparador('<=', valor.evaluar, hasta.evaluar);
      return { tipo: 'BOOLEAN', evaluar: (t) => y(minimo(t), maximo(t)) };
    }
    case 'en': {
      const iguales = e.lista.map((elemento) => {
        const [a, b] = compatibles(e.operando, elemento, ambito);
        return comparador('=', a.evaluar, b.evaluar);
      });
      return {
        tipo: 'BOOLEAN',
        evaluar: (t) => {
          let resultado: Logico = false;
          for (const igual of iguales) {
            resultado = o(resultado, igual(t));
            if (resultado === true) return true;
          }
          return resultado;
        },
      };
    }
    case 'como': {
      const texto = exigir(e.operando, ambito, esTexto, 'un texto');
      const patron = exigir(e.patron, ambito, esTexto, 'un texto');
      return {
        tipo: 'BOOLEAN',
        evaluar: (t) => {
          const a = texto.evaluar(t);
          const b = patron.evaluar(t);
          return a === null || b === null ? null : coincideLike(a as string, b as string);
        },
      };
    }
    case 'esNulo': {
      const operando = compilar(e.operando, ambito);
      return { tipo: 'BOOLEAN', evaluar: (t) => operando.evaluar(t) === null };
    }
    case 'aritmetica': return compilarAritmetica(e, ambito);
  }
}

/** Compila algo que tiene que ser verdadero, falso o desconocido. */
export function compilarCondicion(e: Expresion, ambito: Ambito): (tupla: Tupla) => Logico {
  const { tipo, evaluar } = compilar(e, ambito);
  if (tipo !== null && tipo !== 'BOOLEAN') {
    throw new ErrorSql(`Aquí va una condición, pero «${escribir(e)}» es de tipo ${tipo}.`, e.tramo);
  }
  return evaluar as (tupla: Tupla) => Logico;
}

/** Subexpresiones directas, para recorrer el árbol sin repetir el switch. */
export function hijas(e: Expresion): Expresion[] {
  switch (e.clase) {
    case 'literal': case 'columna': return [];
    case 'no': case 'menos': case 'esNulo': return [e.operando];
    case 'logica': case 'comparacion': case 'aritmetica': return [e.izquierda, e.derecha];
    case 'entre': return [e.operando, e.desde, e.hasta];
    case 'en': return [e.operando, ...e.lista];
    case 'como': return [e.operando, e.patron];
    case 'agregado': return e.argumento ? [e.argumento] : [];
  }
}

export function agregadosDe(e: Expresion): Agregado[] {
  return e.clase === 'agregado' ? [e] : hijas(e).flatMap(agregadosDe);
}

/** Posiciones de las tablas que hacen falta para evaluar la expresión. */
export function tablasDe(e: Expresion, ambito: Ambito): Set<number> {
  if (e.clase === 'columna') return new Set([resolver(e, ambito).tabla]);
  return new Set(hijas(e).flatMap((hija) => [...tablasDe(hija, ambito)]));
}

// ---------- Tipos ----------

const esNumero = (tipo: Tipo): boolean => tipo === 'INTEGER' || tipo === 'REAL';
const esTexto = (tipo: Tipo): boolean => tipo === 'TEXT';

export function tipoDe(valor: Valor): Tipo | null {
  if (valor === null) return null;
  if (typeof valor === 'number') return Number.isInteger(valor) ? 'INTEGER' : 'REAL';
  return typeof valor === 'string' ? 'TEXT' : 'BOOLEAN';
}

function exigir(e: Expresion, ambito: Ambito, vale: (tipo: Tipo) => boolean, que: string): Compilada {
  const compilada = compilar(e, ambito);
  if (compilada.tipo !== null && !vale(compilada.tipo)) {
    throw new ErrorSql(`Esperaba ${que}, pero «${escribir(e)}» es de tipo ${compilada.tipo}.`, e.tramo);
  }
  return compilada;
}

function compatibles(izquierda: Expresion, derecha: Expresion, ambito: Ambito): [Compilada, Compilada] {
  const a = compilar(izquierda, ambito);
  const b = compilar(derecha, ambito);
  const iguales = a.tipo === null || b.tipo === null || a.tipo === b.tipo || (esNumero(a.tipo) && esNumero(b.tipo));
  if (!iguales) {
    throw new ErrorSql(
      `No se puede comparar «${escribir(izquierda)}» (${a.tipo}) con «${escribir(derecha)}» (${b.tipo}).`,
      { inicio: izquierda.tramo.inicio, fin: derecha.tramo.fin },
    );
  }
  return [a, b];
}

// ---------- Operaciones ----------

const CUMPLE: Record<OperadorComparacion, (orden: number) => boolean> = {
  '=': (n) => n === 0,
  '<>': (n) => n !== 0,
  '<': (n) => n < 0,
  '<=': (n) => n <= 0,
  '>': (n) => n > 0,
  '>=': (n) => n >= 0,
};

function comparador(operador: OperadorComparacion, a: Evaluador, b: Evaluador): (t: Tupla) => Logico {
  const cumple = CUMPLE[operador];
  return (t) => {
    const va = a(t);
    const vb = b(t);
    return va === null || vb === null ? null : cumple(comparar(va, vb));
  };
}

function compilarAritmetica(e: Extract<Expresion, { clase: 'aritmetica' }>, ambito: Ambito): Compilada {
  if (e.operador === '||') {
    const a = exigir(e.izquierda, ambito, (tipo) => tipo !== 'BOOLEAN', 'un texto o un número');
    const b = exigir(e.derecha, ambito, (tipo) => tipo !== 'BOOLEAN', 'un texto o un número');
    return {
      tipo: 'TEXT',
      evaluar: (t) => {
        const va = a.evaluar(t);
        const vb = b.evaluar(t);
        return va === null || vb === null ? null : `${va}${vb}`;
      },
    };
  }
  const a = exigir(e.izquierda, ambito, esNumero, 'un número');
  const b = exigir(e.derecha, ambito, esNumero, 'un número');
  const { operador, tramo } = e;
  const entero = operador !== '/' && a.tipo !== 'REAL' && b.tipo !== 'REAL';
  return {
    tipo: a.tipo === null || b.tipo === null ? null : entero ? 'INTEGER' : 'REAL',
    evaluar: (t) => {
      const va = a.evaluar(t);
      const vb = b.evaluar(t);
      return va === null || vb === null ? null : operar(operador, va as number, vb as number, tramo);
    },
  };
}

function operar(operador: Exclude<OperadorAritmetico, '||'>, a: number, b: number, tramo: Tramo): number {
  if (b === 0 && (operador === '/' || operador === '%')) throw new ErrorSql('División entre cero.', tramo);
  const resultado = operador === '+' ? a + b
    : operador === '-' ? a - b
    : operador === '*' ? a * b
    : operador === '/' ? a / b
    : a % b;
  if (!Number.isFinite(resultado)) throw new ErrorSql('El resultado es demasiado grande.', tramo);
  return resultado;
}
