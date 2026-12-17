/** Tramo del texto SQL, en posiciones de carácter: [inicio, fin). */
export interface Tramo {
  inicio: number;
  fin: number;
}

/** Error que se le puede enseñar a quien escribe la consulta, con el sitio exacto. */
export class ErrorSql extends Error {
  readonly tramo: Tramo | null;

  constructor(mensaje: string, tramo: Tramo | null = null) {
    super(mensaje);
    this.name = 'ErrorSql';
    this.tramo = tramo;
  }
}

/** Línea y columna (desde 1) de una posición del texto. */
export function situar(sql: string, posicion: number): { linea: number; columna: number } {
  const antes = sql.slice(0, posicion).split('\n');
  return { linea: antes.length, columna: antes[antes.length - 1]!.length + 1 };
}

/** Devuelve « ¿Querías decir X?» si algún candidato está a una o dos erratas; si no, nada. */
export function sugerencia(escrito: string, candidatos: Iterable<string>): string {
  let mejor = '';
  let menor = Math.min(3, Math.ceil((escrito.length + 1) / 2));
  for (const candidato of candidatos) {
    const distancia = distanciaEdicion(escrito, candidato);
    if (distancia < menor) {
      menor = distancia;
      mejor = candidato;
    }
  }
  return mejor ? ` ¿Querías decir «${mejor}»?` : '';
}

function distanciaEdicion(a: string, b: string): number {
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const actual = [i];
    for (let j = 1; j <= b.length; j++) {
      const cambio = anterior[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
      actual.push(Math.min(cambio, anterior[j]! + 1, actual[j - 1]! + 1));
    }
    anterior = actual;
  }
  return anterior[b.length]!;
}
