import { ErrorSql, type Tramo } from './errores';

export const RESERVADAS = new Set([
  'SELECT', 'DISTINCT', 'FROM', 'AS', 'JOIN', 'INNER', 'ON', 'WHERE', 'AND', 'OR', 'NOT', 'BETWEEN', 'IN', 'LIKE',
  'IS', 'NULL', 'TRUE', 'FALSE', 'GROUP', 'BY', 'HAVING', 'ORDER', 'ASC', 'DESC', 'LIMIT', 'OFFSET', 'INSERT', 'INTO',
  'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'INDEX', 'DROP', 'PRIMARY', 'KEY', 'EXPLAIN',
  'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'UNION',
]);

export type TipoFicha = 'palabra' | 'nombre' | 'numero' | 'texto' | 'signo' | 'fin';

export interface Ficha extends Tramo {
  tipo: TipoFicha;
  /** Palabras reservadas en mayúsculas, nombres en minúsculas y textos ya sin comillas. */
  valor: string;
}

const BLANCO = /(?:\s+|--[^\n]*)+/y;
const NUMERO = /(?:\d+(?:\.\d+)?|\.\d+)/y;
const PALABRA = /[\p{L}_][\p{L}\p{N}_]*/uy;
const SIGNO = /<>|!=|<=|>=|\|\||[=<>+\-*/%(),.;]/y;

/** Parte el texto en fichas. La última siempre es de tipo «fin». */
export function trocear(sql: string): Ficha[] {
  const fichas: Ficha[] = [];
  let i = 0;

  const casar = (patron: RegExp): string | null => {
    patron.lastIndex = i;
    return patron.exec(sql)?.[0] ?? null;
  };
  const anotar = (tipo: TipoFicha, valor: string, largo: number): void => {
    fichas.push({ tipo, valor, inicio: i, fin: i + largo });
    i += largo;
  };

  while (i < sql.length) {
    const blanco = casar(BLANCO);
    if (blanco) {
      i += blanco.length;
      continue;
    }
    const letra = sql[i]!;
    if (letra === "'" || letra === '"') {
      const { valor, largo } = leerEntrecomillado(sql, i, letra);
      anotar(letra === "'" ? 'texto' : 'nombre', letra === "'" ? valor : valor.toLowerCase(), largo);
      continue;
    }
    const numero = casar(NUMERO);
    if (numero) {
      anotar('numero', numero, numero.length);
      continue;
    }
    const palabra = casar(PALABRA);
    if (palabra) {
      const mayusculas = palabra.toUpperCase();
      if (RESERVADAS.has(mayusculas)) anotar('palabra', mayusculas, palabra.length);
      else anotar('nombre', palabra.toLowerCase(), palabra.length);
      continue;
    }
    const signo = casar(SIGNO);
    if (signo) {
      anotar('signo', signo === '!=' ? '<>' : signo, signo.length);
      continue;
    }
    throw new ErrorSql(`No entiendo el carácter «${letra}».`, { inicio: i, fin: i + 1 });
  }
  fichas.push({ tipo: 'fin', valor: '', inicio: sql.length, fin: sql.length });
  return fichas;
}

/** Dentro de las comillas, la propia comilla se escribe doble: 'L''Alfàs'. */
function leerEntrecomillado(sql: string, inicio: number, comilla: string): { valor: string; largo: number } {
  let valor = '';
  let i = inicio + 1;
  while (i < sql.length) {
    if (sql[i] !== comilla) valor += sql[i++];
    else if (sql[i + 1] === comilla) {
      valor += comilla;
      i += 2;
    } else return { valor, largo: i + 1 - inicio };
  }
  throw new ErrorSql(`Falta la comilla de cierre (${comilla}).`, { inicio, fin: sql.length });
}
