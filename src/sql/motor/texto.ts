import type { Columna, Expresion } from './ast';
import { literal } from './valores';

const NIVEL_OR = 1;
const NIVEL_AND = 2;
const NIVEL_NOT = 3;
const NIVEL_PREDICADO = 4;
const NIVEL_SUMA = 5;
const NIVEL_PRODUCTO = 6;
const NIVEL_SIGNO = 7;
const NIVEL_PRIMARIA = 8;

const nombrar = (c: Columna): string => (c.tabla ? `${c.tabla}.${c.nombre}` : c.nombre);

/**
 * Vuelve a escribir una expresión como SQL, con los paréntesis justos. Con otra
 * función para nombrar columnas sirve también de huella: dos expresiones
 * equivalentes salvo en cómo citan la columna dan el mismo texto.
 */
export function escribir(e: Expresion, columna: (c: Columna) => string = nombrar): string {
  const con = (hija: Expresion, minimo: number): string => {
    const texto = escribir(hija, columna);
    return nivel(hija) < minimo ? `(${texto})` : texto;
  };
  switch (e.clase) {
    case 'literal': return literal(e.valor);
    case 'columna': return columna(e);
    case 'menos': return `-${con(e.operando, NIVEL_PRIMARIA)}`;
    case 'no': return escribirNegada(e.operando, con);
    case 'logica': {
      const propio = nivel(e);
      return `${con(e.izquierda, propio)} ${e.operador} ${con(e.derecha, propio + 1)}`;
    }
    case 'aritmetica': {
      const propio = nivel(e);
      return `${con(e.izquierda, propio)} ${e.operador} ${con(e.derecha, propio + 1)}`;
    }
    case 'comparacion': return `${con(e.izquierda, NIVEL_SUMA)} ${e.operador} ${con(e.derecha, NIVEL_SUMA)}`;
    case 'entre': case 'en': case 'como': case 'esNulo': return predicado(e, '', con);
    case 'agregado':
      return `${e.funcion}(${e.distintos ? 'DISTINCT ' : ''}${e.argumento ? escribir(e.argumento, columna) : '*'})`;
  }
}

type Escritor = (hija: Expresion, minimo: number) => string;
type Predicado = Extract<Expresion, { clase: 'entre' | 'en' | 'como' | 'esNulo' }>;

function escribirNegada(operando: Expresion, con: Escritor): string {
  switch (operando.clase) {
    case 'entre': case 'en': case 'como': case 'esNulo': return predicado(operando, 'NOT ', con);
    default: return `NOT ${con(operando, NIVEL_NOT)}`;
  }
}

function predicado(e: Predicado, no: '' | 'NOT ', con: Escritor): string {
  const sujeto = con(e.operando, NIVEL_SUMA);
  switch (e.clase) {
    case 'entre': return `${sujeto} ${no}BETWEEN ${con(e.desde, NIVEL_SUMA)} AND ${con(e.hasta, NIVEL_SUMA)}`;
    case 'en': return `${sujeto} ${no}IN (${e.lista.map((v) => con(v, 0)).join(', ')})`;
    case 'como': return `${sujeto} ${no}LIKE ${con(e.patron, NIVEL_SUMA)}`;
    case 'esNulo': return `${sujeto} IS ${no}NULL`;
  }
}

function nivel(e: Expresion): number {
  switch (e.clase) {
    case 'logica': return e.operador === 'OR' ? NIVEL_OR : NIVEL_AND;
    case 'no': return NIVEL_NOT;
    case 'comparacion': case 'entre': case 'en': case 'como': case 'esNulo': return NIVEL_PREDICADO;
    case 'aritmetica': return ['*', '/', '%'].includes(e.operador) ? NIVEL_PRODUCTO : NIVEL_SUMA;
    case 'menos': return NIVEL_SIGNO;
    default: return NIVEL_PRIMARIA;
  }
}
