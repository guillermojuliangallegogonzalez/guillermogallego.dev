import type { Expresion, OperadorComparacion } from './ast';
import { enRango, type Limite, type Rango } from './arbol-b';
import { compilar, resolver, tablasDe, type Ambito } from './expresiones';
import { comparar, type Valor } from './valores';

/** Valores de una columna que pueden cumplir una condición: lo que un índice sabe buscar. */
export type Acotacion =
  | { clase: 'puntos'; valores: Valor[] }
  | { clase: 'rango'; rango: Rango };

const INVERSO: Record<OperadorComparacion, OperadorComparacion> = {
  '=': '=', '<>': '<>', '<': '>', '<=': '>=', '>': '<', '>=': '<=',
};

/**
 * Si la condición tiene la forma «columna frente a constantes», dice qué
 * columna acota y a qué valores. Para cualquier otra forma devuelve null.
 */
export function acotar(e: Expresion, ambito: Ambito): { columna: number; acotacion: Acotacion } | null {
  const con = (sujeto: Expresion, construir: () => Acotacion): { columna: number; acotacion: Acotacion } | null =>
    sujeto.clase === 'columna' ? { columna: resolver(sujeto, ambito).columna, acotacion: construir() } : null;
  const constante = (x: Expresion): boolean => tablasDe(x, ambito).size === 0;
  const valor = (x: Expresion): Valor => compilar(x, ambito).evaluar([]);

  switch (e.clase) {
    case 'comparacion': {
      if (e.operador === '<>') return null;
      if (constante(e.derecha)) return con(e.izquierda, () => deComparacion(e.operador, valor(e.derecha)));
      if (constante(e.izquierda)) return con(e.derecha, () => deComparacion(INVERSO[e.operador], valor(e.izquierda)));
      return null;
    }
    case 'entre':
      if (!constante(e.desde) || !constante(e.hasta)) return null;
      return con(e.operando, () => cruzar(deComparacion('>=', valor(e.desde)), deComparacion('<=', valor(e.hasta))));
    case 'en':
      if (!e.lista.every(constante)) return null;
      return con(e.operando, () => puntos(e.lista.map(valor)));
    default:
      return null;
  }
}

/** Comparar con NULL nunca es verdadero, así que no hay ningún valor que buscar. */
function deComparacion(operador: OperadorComparacion, valor: Valor): Acotacion {
  if (valor === null || operador === '=') return puntos([valor]);
  const limite: Limite = { valor, incluido: operador === '<=' || operador === '>=' };
  const porAbajo = operador === '>' || operador === '>=';
  return { clase: 'rango', rango: { desde: porAbajo ? limite : null, hasta: porAbajo ? null : limite } };
}

function puntos(valores: Valor[]): Acotacion {
  return { clase: 'puntos', valores: [...new Set(valores)].filter((v) => v !== null).sort(comparar) };
}

/** Valores que cumplen las dos a la vez. */
export function cruzar(a: Acotacion, b: Acotacion): Acotacion {
  if (a.clase === 'puntos') return { clase: 'puntos', valores: a.valores.filter((v) => contiene(b, v)) };
  if (b.clase === 'puntos') return cruzar(b, a);
  return {
    clase: 'rango',
    rango: {
      desde: masEstricto(a.rango.desde, b.rango.desde, 1),
      hasta: masEstricto(a.rango.hasta, b.rango.hasta, -1),
    },
  };
}

function contiene(a: Acotacion, v: Valor): boolean {
  return a.clase === 'puntos' ? a.valores.includes(v) : enRango(v, a.rango);
}

function masEstricto(a: Limite | null, b: Limite | null, sentido: 1 | -1): Limite | null {
  if (!a || !b) return a ?? b;
  const orden = comparar(a.valor, b.valor) * sentido;
  if (orden === 0) return a.incluido ? b : a;
  return orden > 0 ? a : b;
}
