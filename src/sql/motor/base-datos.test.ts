import { beforeEach, describe, expect, it } from 'vitest';
import { Azar } from './azar';
import { BaseDatos, type Opciones } from './base-datos';
import { ErrorSql } from './errores';
import { recorrerPlan } from './plan';
import type { Fila, Valor } from './valores';

let bd: BaseDatos;
const filas = (sql: string, opciones?: Opciones): Fila[] => bd.ejecutar(sql, opciones).filas;
const nodos = (sql: string, opciones?: Opciones): string[] => recorrerPlan(bd.ejecutar(sql, opciones).plan!).map((n) => n.tipo);
const ordenadas = (lista: readonly Fila[]): string[] => lista.map((f) => JSON.stringify(f)).sort();

function comprobarIndices(): void {
  for (const tabla of bd.tablas.values()) {
    for (const { arbol, columna } of tabla.indices.values()) {
      arbol.comprobar();
      const esperadas = [...tabla.almacen.todas()].filter(([, fila]) => fila[columna] !== null).map(([rid]) => rid);
      expect([...arbol.recorrer({ desde: null, hasta: null })].sort((a, b) => a - b)).toEqual(esperadas.sort((a, b) => a - b));
    }
  }
}

beforeEach(() => {
  bd = new BaseDatos();
});

describe('lógica con NULL', () => {
  beforeEach(() => {
    bd.ejecutar('CREATE TABLE t (id INTEGER PRIMARY KEY, n INTEGER, s TEXT)');
    bd.ejecutar("INSERT INTO t VALUES (1, 10, 'a'), (2, NULL, 'b'), (3, 30, NULL), (4, 10, 'ab')");
  });

  it.each([
    ['n = NULL', []],
    ['n <> 10', [3]],
    ['NOT n = 10', [3]],
    ['n IS NULL', [2]],
    ['n IS NOT NULL', [1, 3, 4]],
    ['n IN (10, NULL)', [1, 4]],
    ['n NOT IN (10, NULL)', []],
    ['n NOT IN (10)', [3]],
    ['n = 10 OR NULL', [1, 4]],
    ['n = 10 OR TRUE', [1, 2, 3, 4]],
    ['NOT (n = 10 AND FALSE)', [1, 2, 3, 4]],
    ['n NOT BETWEEN 20 AND NULL', [1, 4]],
    ["s LIKE 'a%'", [1, 4]],
    ["s NOT LIKE '_'", [4]],
    ["s || 'x' IS NULL", [3]],
    ['n + 1 > 10', [1, 3, 4]],
  ])('WHERE %s', (condicion, esperadas) => {
    expect(filas(`SELECT id FROM t WHERE ${condicion} ORDER BY id`).map((f) => f[0])).toEqual(esperadas);
    bd.ejecutar('CREATE INDEX t_n ON t (n)');
    expect(filas(`SELECT id FROM t WHERE ${condicion} ORDER BY id`, { forzar: 't_n' }).map((f) => f[0])).toEqual(esperadas);
  });

  it('los agregados se saltan los NULL y COUNT(*) no', () => {
    expect(filas('SELECT COUNT(*), COUNT(n), COUNT(DISTINCT n), SUM(n), AVG(n), MIN(n), MAX(s) FROM t'))
      .toEqual([[4, 3, 2, 50, 50 / 3, 10, 'b']]);
  });

  it('sin filas, COUNT da 0 y los demás NULL; con GROUP BY no hay grupos', () => {
    expect(filas('SELECT COUNT(*), SUM(n), MAX(n) FROM t WHERE id > 99')).toEqual([[0, null, null]]);
    expect(filas('SELECT n, COUNT(*) FROM t WHERE id > 99 GROUP BY n')).toEqual([]);
  });

  it('los NULL forman un grupo, van los últimos al ordenar y nunca casan en un JOIN', () => {
    expect(filas('SELECT n, COUNT(*) FROM t GROUP BY n ORDER BY n')).toEqual([[10, 2], [30, 1], [null, 1]]);
    expect(filas('SELECT n FROM t ORDER BY n DESC, id')[0]).toEqual([null]);
    expect(filas('SELECT a.id, b.id FROM t a JOIN t b ON a.n = b.n WHERE a.id = 2')).toEqual([]);
  });
});

describe('frente a una implementación ingenua', () => {
  type Logico = boolean | null;
  type Predicado = (fila: Fila) => Logico;
  interface Condicion { sql: string; cumple: Predicado }

  const COLUMNAS = ['id', 'a', 'b', 'c'];

  function tablaAlAzar(azar: Azar, nombre: string, cantidad: number): Fila[] {
    bd.ejecutar(`CREATE TABLE ${nombre} (id INTEGER PRIMARY KEY, a INTEGER, b INTEGER, c TEXT)`);
    const datos = Array.from({ length: cantidad }, (_, i): Fila => [
      i,
      azar.siguiente() < 0.15 ? null : azar.entero(0, 12),
      azar.siguiente() < 0.15 ? null : azar.entero(0, 60),
      azar.siguiente() < 0.15 ? null : azar.elegir(['ana', 'berta', 'carla', 'ana b', 'x']),
    ]);
    bd.cargar(nombre, datos);
    return datos;
  }

  /** Genera a la vez el SQL y una función JavaScript que decide lo mismo sin usar el motor. */
  function condicionAlAzar(azar: Azar, prefijo: string, nivel = 0): Condicion {
    if (nivel < 3 && azar.siguiente() < 0.5) {
      const p = condicionAlAzar(azar, prefijo, nivel + 1);
      const q = condicionAlAzar(azar, prefijo, nivel + 1);
      switch (azar.entero(0, 3)) {
        case 0: return { sql: `NOT (${p.sql})`, cumple: (f) => { const v = p.cumple(f); return v === null ? null : !v; } };
        case 1: return {
          sql: `(${p.sql} OR ${q.sql})`,
          cumple: (f) => { const v = [p.cumple(f), q.cumple(f)]; return v.includes(true) ? true : v.includes(null) ? null : false; },
        };
        default: return {
          sql: `(${p.sql} AND ${q.sql})`,
          cumple: (f) => { const v = [p.cumple(f), q.cumple(f)]; return v.includes(false) ? false : v.includes(null) ? null : true; },
        };
      }
    }
    const i = azar.entero(0, 2);
    const columna = `${prefijo}${COLUMNAS[i]}`;
    const n = azar.entero(0, 40);
    const m = n + azar.entero(-3, 15);
    const conValor = (f: (v: number) => boolean): Predicado => (fila) => (fila[i] === null ? null : f(fila[i] as number));
    switch (azar.entero(0, 7)) {
      case 0: return { sql: `${columna} = ${n}`, cumple: conValor((v) => v === n) };
      case 1: return { sql: `${columna} < ${n}`, cumple: conValor((v) => v < n) };
      case 2: return { sql: `${n} <= ${columna}`, cumple: conValor((v) => v >= n) };
      case 3: return { sql: `${columna} BETWEEN ${n} AND ${m}`, cumple: conValor((v) => v >= n && v <= m) };
      case 4: return { sql: `${columna} IN (${n}, ${m}, ${n})`, cumple: conValor((v) => v === n || v === m) };
      case 5: return { sql: `${columna} IS NULL`, cumple: (fila) => fila[i] === null };
      case 6: return { sql: `${columna} <> ${n}`, cumple: conValor((v) => v !== n) };
      default: return {
        sql: `${prefijo}c LIKE 'ana%'`,
        cumple: (fila) => (fila[3] === null ? null : (fila[3] as string).startsWith('ana')),
      };
    }
  }

  it('400 WHERE al azar dan lo mismo con cualquier forma de leer la tabla', () => {
    const azar = new Azar(7);
    const datos = tablaAlAzar(azar, 't', 400);
    bd.ejecutar('CREATE INDEX t_a ON t (a)');
    bd.ejecutar('CREATE INDEX t_b ON t (b)');
    for (let i = 0; i < 400; i++) {
      const { sql, cumple } = condicionAlAzar(azar, '');
      const esperadas = ordenadas(datos.filter((f) => cumple(f) === true));
      for (const opciones of [{}, { ignorar: new Set(['t_a', 't_b', 't_pk']) }, { forzar: 't_a' }, { forzar: 't_b' }]) {
        expect(ordenadas(filas(`SELECT * FROM t WHERE ${sql}`, opciones)), sql).toEqual(esperadas);
      }
    }
  });

  it('120 uniones de tres tablas al azar dan lo mismo con índices y sin ellos', () => {
    const azar = new Azar(11);
    const [x, y, z] = [tablaAlAzar(azar, 'x', 60), tablaAlAzar(azar, 'y', 45), tablaAlAzar(azar, 'z', 15)] as const;
    bd.ejecutar('CREATE INDEX x_a ON x (a)');
    bd.ejecutar('CREATE INDEX y_b ON y (b)');
    const vistos = new Set<string>();
    for (let i = 0; i < 120; i++) {
      const [c1, c2] = [azar.entero(0, 2), azar.entero(0, 2)];
      const operador = azar.siguiente() < 0.85 ? '=' : '<';
      const cx = condicionAlAzar(azar, 'x.');
      const cy = condicionAlAzar(azar, 'y.');
      const sql = `SELECT x.id, y.id, z.id FROM x JOIN y ON x.${COLUMNAS[c1]} ${operador} y.${COLUMNAS[c2]}
        JOIN z ON z.id = y.a WHERE ${cx.sql} AND ${cy.sql}`;
      const casan = (p: Valor, q: Valor): boolean => p !== null && q !== null && (operador === '=' ? p === q : p < q);
      const esperadas: Fila[] = [];
      for (const fx of x) for (const fy of y) for (const fz of z) {
        if (casan(fx[c1]!, fy[c2]!) && fz[0] === fy[1] && cx.cumple(fx) === true && cy.cumple(fy) === true) {
          esperadas.push([fx[0]!, fy[0]!, fz[0]!]);
        }
      }
      expect(ordenadas(filas(sql)), sql).toEqual(ordenadas(esperadas));
      expect(ordenadas(filas(sql, { ignorar: new Set(['x_a', 'y_b', 'x_pk', 'y_pk', 'z_pk']) })), sql).toEqual(ordenadas(esperadas));
      nodos(sql).forEach((tipo) => vistos.add(tipo));
    }
    // Si el azar no pasara por las tres formas de unir, la prueba valdría menos de lo que parece.
    expect([...vistos]).toEqual(expect.arrayContaining(['hash', 'bucleIndice', 'bucle']));
  });

  it('GROUP BY, HAVING y los agregados coinciden con un cálculo a mano', () => {
    const azar = new Azar(13);
    const datos = tablaAlAzar(azar, 't', 500);
    const grupos = new Map<Valor, Fila[]>();
    for (const fila of datos) grupos.set(fila[1]!, [...(grupos.get(fila[1]!) ?? []), fila]);
    const esperadas = [...grupos].filter(([, g]) => g.length > 35).map(([a, g]): Fila => {
      const b = g.map((f) => f[2]).filter((v) => v !== null) as number[];
      const suma = b.reduce((s, v) => s + v, 0);
      return [a, g.length, b.length, new Set(b).size, suma, suma / b.length, Math.min(...b), Math.max(...b)];
    });
    expect(esperadas.length).toBeGreaterThan(2);
    expect(ordenadas(filas(`SELECT a, COUNT(*), COUNT(b), COUNT(DISTINCT b), SUM(b), AVG(b), MIN(b), MAX(b)
      FROM t GROUP BY a HAVING COUNT(*) > 35`))).toEqual(ordenadas(esperadas));
  });

  it('miles de INSERT, UPDATE y DELETE dejan la tabla y los índices como un Map', () => {
    const azar = new Azar(17);
    bd.ejecutar('CREATE TABLE t (id INTEGER PRIMARY KEY, a INTEGER, c TEXT)');
    bd.ejecutar('CREATE INDEX t_a ON t (a)');
    bd.ejecutar('CREATE INDEX t_c ON t (c)');
    const referencia = new Map<number, Fila>();
    for (let i = 0; i < 2500; i++) {
      const id = azar.entero(0, 400);
      const a = azar.siguiente() < 0.1 ? null : azar.entero(0, 30);
      // Textos de largo muy distinto para que las filas tengan que mudarse de página.
      const c = 'x'.repeat(azar.entero(0, 1) * azar.entero(0, 300));
      const tirada = azar.siguiente();
      if (tirada < 0.5) {
        const insertar = () => bd.ejecutar(`INSERT INTO t VALUES (${id}, ${a}, '${c}')`);
        if (referencia.has(id)) expect(insertar).toThrow(ErrorSql);
        else {
          insertar();
          referencia.set(id, [id, a, c]);
        }
      } else if (tirada < 0.8) {
        bd.ejecutar(`UPDATE t SET a = a + 1, c = '${c}' WHERE id BETWEEN ${id} AND ${id + 5}`);
        for (const [clave, f] of referencia) {
          if (clave >= id && clave <= id + 5) referencia.set(clave, [clave, f[1] === null ? null : (f[1] as number) + 1, c]);
        }
      } else {
        const limite = azar.entero(0, 30);
        bd.ejecutar(`DELETE FROM t WHERE a = ${limite} AND id > ${id}`);
        for (const [clave, f] of referencia) if (f[1] === limite && clave > id) referencia.delete(clave);
      }
      if (i % 100 === 0) {
        comprobarIndices();
        expect(filas('SELECT * FROM t ORDER BY id')).toEqual([...referencia.values()].sort((p, q) => (p[0] as number) - (q[0] as number)));
      }
    }
    expect(referencia.size).toBeGreaterThan(50);
  });
});

describe('SELECT', () => {
  beforeEach(() => {
    bd.ejecutar('CREATE TABLE autores (id INTEGER PRIMARY KEY, nombre TEXT)');
    bd.ejecutar('CREATE TABLE libros (id INTEGER PRIMARY KEY, autor INTEGER, titulo TEXT, paginas INTEGER)');
    bd.ejecutar("INSERT INTO autores VALUES (1, 'Iria'), (2, 'Bruno'), (3, 'Vega')");
    bd.ejecutar("INSERT INTO libros VALUES (1, 1, 'Niebla', 100), (2, 1, 'Faro', 300), (3, 2, 'Olmo', 200), (4, NULL, 'Anónimo', 50)");
  });

  it('une, pone alias y mantiene el orden de columnas del FROM con el asterisco', () => {
    const r = bd.ejecutar('SELECT * FROM libros l JOIN autores a ON a.id = l.autor WHERE l.id = 3');
    expect(r.columnas).toEqual(['id', 'autor', 'titulo', 'paginas', 'id', 'nombre']);
    expect(r.filas).toEqual([[3, 2, 'Olmo', 200, 2, 'Bruno']]);
    expect(bd.ejecutar('SELECT a.*, l.paginas / 2 AS mitad FROM libros l JOIN autores a ON a.id = l.autor WHERE l.id = 3'))
      .toMatchObject({ columnas: ['id', 'nombre', 'mitad'], filas: [[2, 'Bruno', 100]] });
  });

  it('ordena por alias, por número y por una expresión que no se muestra', () => {
    expect(filas('SELECT titulo AS t FROM libros ORDER BY t LIMIT 2')).toEqual([['Anónimo'], ['Faro']]);
    expect(filas('SELECT titulo, paginas FROM libros ORDER BY 2 DESC LIMIT 1')).toEqual([['Faro', 300]]);
    expect(filas('SELECT titulo FROM libros ORDER BY -paginas LIMIT 1 OFFSET 1')).toEqual([['Olmo']]);
    expect(filas('SELECT titulo FROM libros LIMIT 0')).toEqual([]);
  });

  it('agrupa una unión y calcula con los agregados', () => {
    expect(filas(`SELECT a.nombre, SUM(l.paginas) * 2 AS doble FROM autores a JOIN libros l ON l.autor = a.id
      GROUP BY a.nombre HAVING COUNT(*) >= 1 ORDER BY doble DESC`)).toEqual([['Iria', 800], ['Bruno', 400]]);
    expect(filas('SELECT DISTINCT autor FROM libros ORDER BY autor')).toEqual([[1], [2], [null]]);
  });

  it('LIMIT deja de leer páginas en cuanto tiene bastante', () => {
    bd.ejecutar('CREATE TABLE g (id INTEGER PRIMARY KEY)');
    bd.cargar('g', Array.from({ length: 5000 }, (_, i) => [i]));
    expect(bd.ejecutar('SELECT id FROM g LIMIT 3').paginas.total).toBe(1);
  });
});

describe('freno', () => {
  it('para las uniones desbocadas y deja pasar las normales', () => {
    bd.ejecutar('CREATE TABLE t (id INTEGER PRIMARY KEY)');
    bd.cargar('t', Array.from({ length: 300 }, (_, i) => [i]));
    const sql = (operador: string) => `SELECT COUNT(*) FROM t a JOIN t b ON a.id ${operador} b.id`;
    expect(() => bd.ejecutar(sql('<>'), { maximoPasos: 50_000 })).toThrow('demasiadas filas');
    expect(filas(sql('='), { maximoPasos: 50_000 })).toEqual([[300]]);
  });
});

describe('planificador', () => {
  beforeEach(() => {
    const azar = new Azar(3);
    bd.ejecutar('CREATE TABLE ventas (id INTEGER PRIMARY KEY, cliente INTEGER, dia INTEGER, nota TEXT)');
    bd.cargar('ventas', Array.from({ length: 8000 }, (_, i): Fila => [i, azar.entero(1, 800), Math.floor(i / 20), 'nota de relleno']));
    bd.ejecutar('CREATE TABLE clientes (id INTEGER PRIMARY KEY, ciudad TEXT)');
    bd.cargar('clientes', Array.from({ length: 800 }, (_, i): Fila => [i + 1, i < 2 ? 'Faro' : 'Otra']));
  });

  it('con índice lee muchas menos páginas y devuelve lo mismo', () => {
    const sql = 'SELECT * FROM ventas WHERE cliente = 123 ORDER BY id';
    const antes = bd.ejecutar(sql);
    bd.ejecutar('CREATE INDEX v_cliente ON ventas (cliente)');
    const despues = bd.ejecutar(sql);
    expect(despues.filas).toEqual(antes.filas);
    expect(antes.paginas).toEqual({ indice: 0, tabla: bd.tablas.get('ventas')!.almacen.totalPaginas, total: antes.paginas.total });
    expect(despues.paginas.total).toBeLessThan(antes.paginas.total / 10);
    bd.ejecutar('DROP INDEX v_cliente');
    expect(bd.ejecutar(sql).paginas).toEqual(antes.paginas);
  });

  it('prefiere la tabla entera cuando el índice obligaría a leer más', () => {
    bd.ejecutar('CREATE INDEX v_cliente ON ventas (cliente)');
    const sql = 'SELECT COUNT(*) FROM ventas WHERE cliente > 100';
    const elegido = bd.ejecutar(sql);
    expect(nodos(sql)).toContain('tabla');
    expect(elegido.paginas.total).toBeLessThan(bd.ejecutar(sql, { forzar: 'v_cliente' }).paginas.total);
  });

  it('une en un solo rango las condiciones sobre la misma columna', () => {
    bd.ejecutar('CREATE INDEX v_dia ON ventas (dia)');
    const r = bd.ejecutar('SELECT id FROM ventas WHERE dia >= 100 AND 103 > dia AND dia <> 101');
    expect(r.filas).toHaveLength(40);
    const acceso = recorrerPlan(r.plan!).find((n) => n.tipo === 'indice')!;
    expect(acceso.medida).toMatchObject({ busquedas: 1, examinadas: 60, filas: 40 });
    expect(Math.abs(acceso.filasEstimadas - 60)).toBeLessThan(60);
  });

  it('usa el índice dentro del bucle si hay pocas filas fuera, y hash si hay muchas', () => {
    bd.ejecutar('CREATE INDEX v_cliente ON ventas (cliente)');
    const union = 'SELECT v.id FROM clientes c JOIN ventas v ON v.cliente = c.id';
    expect(nodos(`${union} WHERE c.id = 5`)).toContain('bucleIndice');
    expect(nodos(union)).toContain('hash');
  });

  it('EXPLAIN enseña el plan sin leer ninguna página', () => {
    const r = bd.ejecutar('EXPLAIN SELECT * FROM ventas WHERE id = 5');
    expect(r.paginas.total).toBe(0);
    expect(r.filas.map((f) => f[0]).join('\n')).toContain('ventas_pk');
    bd.ejecutar('EXPLAIN DELETE FROM ventas');
    expect(filas('SELECT COUNT(*) FROM ventas')).toEqual([[8000]]);
  });
});

describe('cambios', () => {
  beforeEach(() => {
    bd.ejecutar('CREATE TABLE t (id INTEGER PRIMARY KEY, n INTEGER NOT NULL, r REAL)');
    bd.ejecutar('INSERT INTO t VALUES (1, 1, 0.5), (2, 2, 1), (3, 3, NULL)');
  });

  it('un INSERT que falla a medias no deja ninguna fila', () => {
    expect(() => bd.ejecutar('INSERT INTO t VALUES (4, 4, 4), (1, 1, 1)')).toThrow('clave primaria 1');
    expect(() => bd.ejecutar('INSERT INTO t VALUES (5, 4, 4), (5, 1, 1)')).toThrow('clave primaria 5');
    expect(filas('SELECT COUNT(*) FROM t')).toEqual([[3]]);
  });

  it('un UPDATE puede correr las claves una posición, pero no repetirlas', () => {
    bd.ejecutar('UPDATE t SET id = id + 1');
    expect(filas('SELECT id FROM t ORDER BY id')).toEqual([[2], [3], [4]]);
    expect(() => bd.ejecutar('UPDATE t SET id = 2 WHERE id = 3')).toThrow('clave primaria 2');
    expect(() => bd.ejecutar('UPDATE t SET id = 9')).toThrow('clave primaria 9');
    comprobarIndices();
  });

  it('un UPDATE que agranda las filas no las cambia dos veces', () => {
    bd.ejecutar('CREATE TABLE g (id INTEGER PRIMARY KEY, n INTEGER, s TEXT)');
    bd.cargar('g', Array.from({ length: 300 }, (_, i) => [i, 0, '']));
    const r = bd.ejecutar(`UPDATE g SET n = n + 1, s = '${'z'.repeat(200)}'`);
    expect(r.mensaje).toBe('300 filas modificadas');
    expect(filas('SELECT MIN(n), MAX(n), COUNT(*) FROM g')).toEqual([[1, 1, 300]]);
    comprobarIndices();
  });
});

describe('errores con posición', () => {
  beforeEach(() => {
    bd.ejecutar('CREATE TABLE t (id INTEGER PRIMARY KEY, n INTEGER NOT NULL, s TEXT)');
    bd.ejecutar("INSERT INTO t VALUES (1, 0, 'a')");
  });

  it.each([
    ['SELECT * FROM tt', '¿Querías decir «t»?', 'tt'],
    ['SELECT m FROM t', 'No existe la columna «m» en t', 'm'],
    ['SELECT x.n FROM t', 'ninguna tabla llamada «x»', 'x.n'],
    ['SELECT id FROM t a JOIN t b ON a.id = b.id', 'está en varias tablas', 'id'],
    ['SELECT * FROM t JOIN t ON 1 = 1', 'repetido', 't'],
    ["SELECT * FROM t WHERE n = 'uno'", 'No se puede comparar', "n = 'uno'"],
    ['SELECT * FROM t WHERE n', 'Aquí va una condición', 'n'],
    ['SELECT n + s FROM t', 'Esperaba un número', 's'],
    ['SELECT n / 0 FROM t', 'División entre cero', 'n / 0'],
    ['SELECT n, COUNT(*) FROM t', 'GROUP BY', 'n'],
    ['SELECT id FROM t WHERE COUNT(*) > 1', 'COUNT solo puede ir', 'COUNT(*)'],
    ['SELECT SUM(s) FROM t', 'SUM necesita números', 'SUM(s)'],
    ['SELECT DISTINCT n FROM t ORDER BY s', 'DISTINCT', 's'],
    ['SELECT n FROM t ORDER BY 2', 'no hay ninguna con el número 2', '2'],
    ['INSERT INTO t VALUES (2, NULL, NULL)', 'no admite NULL', 'NULL'],
    ['INSERT INTO t VALUES (2, 1.5, NULL)', 'INTEGER', '1.5'],
    ['INSERT INTO t (id, n) VALUES (2)', '1 valor para 2 columnas', '(2)'],
    ['UPDATE t SET n = s', 'no admite un valor TEXT', 's'],
    ['CREATE INDEX i ON t (zz)', 'no tiene la columna', 'zz'],
    ['CREATE INDEX t_pk ON t (n)', 'Ya existe un índice', 't_pk'],
    ['DROP INDEX t_pk', 'clave primaria', 't_pk'],
    ['DROP INDEX nada', 'No existe el índice', 'nada'],
  ])('%s', (sql, mensaje, marcado) => {
    let error: unknown;
    try {
      bd.ejecutar(sql);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorSql);
    const { message, tramo } = error as ErrorSql;
    expect(message).toContain(mensaje);
    expect(sql.slice(tramo!.inicio, tramo!.fin)).toBe(marcado);
  });
});
