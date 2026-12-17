/** NULL se representa con null, también como resultado lógico «desconocido». */
export type Valor = number | string | boolean | null;
export type Fila = readonly Valor[];
export type Tipo = 'INTEGER' | 'REAL' | 'TEXT' | 'BOOLEAN';
/** Resultado de una condición en lógica trivalente. */
export type Logico = boolean | null;

/**
 * Orden entre dos valores no nulos del mismo tipo. El texto se compara por
 * código de carácter: es rápido y estable, aunque deja la «ñ» detrás de la «z».
 */
export function comparar(a: Valor, b: Valor): number {
  return a! < b! ? -1 : a! > b! ? 1 : 0;
}

/** Orden total para ORDER BY: los NULL van después de cualquier valor. */
export function compararConNulos(a: Valor, b: Valor): number {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  return comparar(a, b);
}

/** Falso manda sobre desconocido: FALSE AND NULL es FALSE. */
export function y(a: Logico, b: Logico): Logico {
  if (a === false || b === false) return false;
  return a === null || b === null ? null : true;
}

/** Verdadero manda sobre desconocido: TRUE OR NULL es TRUE. */
export function o(a: Logico, b: Logico): Logico {
  if (a === true || b === true) return true;
  return a === null || b === null ? null : false;
}

export function no(a: Logico): Logico {
  return a === null ? null : !a;
}

/**
 * LIKE con % (cualquier texto) y _ (un carácter). Voraz con un solo punto de
 * retorno: no puede dispararse en tiempo como una expresión regular.
 */
export function coincideLike(texto: string, patron: string): boolean {
  const t = [...texto];
  const p = [...patron];
  let i = 0;
  let j = 0;
  let comodin = -1;
  let reintento = 0;
  while (i < t.length) {
    if (p[j] === '%') {
      comodin = j++;
      reintento = i;
    } else if (j < p.length && (p[j] === '_' || p[j] === t[i])) {
      i++;
      j++;
    } else if (comodin >= 0) {
      j = comodin + 1;
      i = ++reintento;
    } else {
      return false;
    }
  }
  while (p[j] === '%') j++;
  return j === p.length;
}

/** Clave de texto sin ambigüedad para agrupar o cruzar por varios valores. */
export function claveDe(valores: readonly Valor[]): string {
  return JSON.stringify(valores);
}

/** Escribe un valor como literal SQL. */
export function literal(valor: Valor): string {
  if (valor === null) return 'NULL';
  if (typeof valor === 'string') return `'${valor.replaceAll("'", "''")}'`;
  if (typeof valor === 'boolean') return valor ? 'TRUE' : 'FALSE';
  return String(valor);
}
