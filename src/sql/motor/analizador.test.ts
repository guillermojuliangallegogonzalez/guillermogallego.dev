import { describe, expect, it } from 'vitest';
import { analizar } from './analizador';
import type { Expresion, Select } from './ast';
import { ErrorSql, situar } from './errores';
import { escribir } from './texto';

const select = (sql: string): Select => analizar(sql) as Select;
const condicion = (texto: string): Expresion => select(`SELECT * FROM t WHERE ${texto}`).donde!;

function errorDe(sql: string): ErrorSql {
  try {
    analizar(sql);
  } catch (error) {
    if (error instanceof ErrorSql) return error;
    throw error;
  }
  throw new Error(`Debería haber fallado: ${sql}`);
}

describe('expresiones', () => {
  /** Escribe todos los paréntesis para ver qué ha agrupado con qué. */
  const agrupada = (e: Expresion): string => {
    switch (e.clase) {
      case 'logica': case 'comparacion': case 'aritmetica':
        return `(${agrupada(e.izquierda)} ${e.operador} ${agrupada(e.derecha)})`;
      case 'no': return `(NOT ${agrupada(e.operando)})`;
      case 'menos': return `(-${agrupada(e.operando)})`;
      default: return escribir(e);
    }
  };

  it.each([
    ['a = 1 OR b = 2 AND c = 3', '((a = 1) OR ((b = 2) AND (c = 3)))'],
    ['NOT a = 1 AND b = 2', '((NOT (a = 1)) AND (b = 2))'],
    ['a + 2 * 3 > 7', '((a + (2 * 3)) > 7)'],
    ['a - 2 - 3 = 0', '(((a - 2) - 3) = 0)'],
    ['-a * 2 = 4', '(((-a) * 2) = 4)'],
    ['(a = 1 OR b = 2) AND c = 3', '(((a = 1) OR (b = 2)) AND (c = 3))'],
    ['a BETWEEN 1 AND 2 AND b = 3', '(a BETWEEN 1 AND 2 AND (b = 3))'],
  ])('respeta la precedencia en %s', (texto, esperado) => {
    expect(agrupada(condicion(texto))).toBe(esperado);
  });

  it.each([
    'a NOT IN (1, 2, NULL)', "a LIKE 'x%' OR b IS NOT NULL", 'a NOT BETWEEN 1 AND 2 + b', "(a OR b) AND NOT (c AND d)",
    'a - (b - c) = -(-d)', "nombre = 'L''Alfàs'", 'a <> 1.5',
  ])('escribir y volver a analizar no cambia %s', (texto) => {
    expect(escribir(condicion(texto))).toBe(texto);
  });

  it('entiende comillas dobles, comentarios y mayúsculas mezcladas', () => {
    const s = select('select "Año" from VIAJES -- comentario\nwhere año = 2025;');
    expect(s.tablas[0]!.nombre.texto).toBe('viajes');
    expect(s.seleccion[0]).toMatchObject({ expresion: { clase: 'columna', nombre: 'año' } });
  });
});

describe('sentencias', () => {
  it('analiza un SELECT con todas sus partes', () => {
    const s = select(`SELECT DISTINCT a.x AS uno, COUNT(DISTINCT b.y) FROM a INNER JOIN tabla b ON a.id = b.id
      WHERE a.x > 1 GROUP BY a.x HAVING COUNT(*) > 2 ORDER BY uno DESC, 2 LIMIT 5 OFFSET 10`);
    expect(s.distintos).toBe(true);
    expect(s.tablas.map((t) => t.alias)).toEqual(['a', 'b']);
    expect(s.uniones).toHaveLength(1);
    expect(s.grupos).toHaveLength(1);
    expect(s.teniendo).not.toBeNull();
    expect(s.orden.map((o) => o.descendente)).toEqual([true, false]);
    expect([s.limite, s.salto]).toEqual([5, 10]);
  });

  it('analiza cambios de datos y de esquema', () => {
    expect(analizar('INSERT INTO t (a, b) VALUES (1, 2), (3, 4)')).toMatchObject({ clase: 'insert', filas: [{}, {}] });
    expect(analizar('UPDATE t SET a = a + 1 WHERE b = 2')).toMatchObject({ clase: 'update' });
    expect(analizar('DELETE FROM t')).toMatchObject({ clase: 'delete', donde: null });
    expect(analizar('CREATE TABLE t (id INTEGER PRIMARY KEY, n TEXT NOT NULL, r REAL)')).toMatchObject({
      columnas: [{ clavePrimaria: true, obligatoria: true }, { tipo: 'TEXT', obligatoria: true }, { obligatoria: false }],
    });
    expect(analizar('CREATE INDEX i ON t (n)')).toMatchObject({ clase: 'createIndex' });
    expect(analizar('EXPLAIN SELECT * FROM t')).toMatchObject({ clase: 'explain', sentencia: { clase: 'select' } });
  });
});

describe('errores', () => {
  it.each([
    ['SELECT a FORM t', '¿Querías decir «FROM»?', 'FORM'],
    ['SELECT a FROM t WERE a = 1', '¿Querías decir «WHERE»?', 'WERE'],
    ['SELEC a FROM t', 'SELECT', 'SELEC'],
    ['SELECT * FROM t WHERE', 'se acaba antes de tiempo', ''],
    ["SELECT * FROM t WHERE a = 'x", 'comilla de cierre', "'x"],
    ['SELECT a FROM t WHERE a = 1 2', 'el final de la consulta', '2'],
    ['SELECT a ? FROM t', 'carácter', '?'],
    ['SELECT * FROM a LEFT JOIN b ON 1 = 1', 'LEFT JOIN', 'LEFT'],
    ['SELECT * FROM a, b', 'JOIN', ','],
    ['SELECT * FROM t WHERE a IN (SELECT 1)', 'subconsultas', 'SELECT'],
    ['SELECT MEDIA(a) FROM t', 'No existe la función', 'MEDIA'],
    ['SELECT * FROM t LIMIT 1.5', 'número entero', '1.5'],
    ['SELECT * FROM t WHERE 1 < a < 3', 'AND', '<'],
    ['CREATE TABLE t (a TEXTO)', 'un tipo', 'TEXTO'],
    ['CREATE TABLE select (a TEXT)', 'palabra reservada', 'select'],
    ['   ', 'vacía', ''],
  ])('%s', (sql, mensaje, marcado) => {
    const error = errorDe(sql);
    expect(error.message).toContain(mensaje);
    const { inicio, fin } = error.tramo!;
    expect(sql.slice(inicio, fin)).toBe(marcado);
  });

  it('propone la palabra parecida', () => {
    expect(errorDe('SELEC a FROM t').message).toContain('¿Querías decir «SELECT»?');
  });

  it('calcula línea y columna', () => {
    expect(situar('SELECT a\nFROM t\nWHERE ?', 22)).toEqual({ linea: 3, columna: 7 });
  });

  it('corta las expresiones demasiado anidadas en vez de agotar la pila', () => {
    expect(errorDe(`SELECT * FROM t WHERE ${'('.repeat(50_000)}1`).message).toContain('niveles');
  });
});
