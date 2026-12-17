import { describe, expect, it } from 'vitest';
import { CONSULTAS } from './consultas';
import { crearBaseDeEjemplo, INDICES } from './datos';
import { comparar, paginasTocadas } from './medicion';

const TARJETA = INDICES[0];
const [igualdad, , , agrupada, , poco] = CONSULTAS.map((c) => c.sql) as [string, string, string, string, string, string];

describe('comparación con y sin índice', () => {
  it('quitar el índice de verdad da las mismas cifras que se habían anunciado', () => {
    const bd = crearBaseDeEjemplo();
    const antes = comparar(bd, igualdad, bd.ejecutar(igualdad), [])!;
    expect(antes).toMatchObject({ estado: 'usado', indice: TARJETA });
    expect(antes.con.paginas.total).toBeLessThan(antes.sin.paginas.total / 20);

    bd.ejecutar(`DROP INDEX ${TARJETA.nombre}`);
    const despues = comparar(bd, igualdad, bd.ejecutar(igualdad), [TARJETA])!;
    expect(despues.estado).toBe('quitado');
    expect(despues.sin.paginas).toEqual(antes.sin.paginas);
    expect(despues.con.paginas).toEqual(antes.con.paginas);
    expect(despues.con.filas).toEqual(despues.sin.filas);
    expect(bd.tablas.get('viajes')!.indices.has(TARJETA.nombre)).toBe(false);
  });

  it('enseña el índice descartado con lo que habría costado', () => {
    const bd = crearBaseDeEjemplo();
    const c = comparar(bd, poco, bd.ejecutar(poco), [])!;
    expect(c.estado).toBe('descartado');
    expect(c.con.paginas.total).toBeGreaterThan(c.sin.paginas.total);
    expect(c.con.filas[0]![0]).toBe(c.sin.filas[0]![0]);
  });

  it('no inventa comparación si ningún índice interviene', () => {
    const bd = crearBaseDeEjemplo();
    expect(comparar(bd, agrupada, bd.ejecutar(agrupada), [])).toBeNull();
  });

  it('sin índice se tocan todas las páginas de la tabla', () => {
    const bd = crearBaseDeEjemplo();
    const { con, sin } = comparar(bd, igualdad, bd.ejecutar(igualdad), [])!;
    expect(paginasTocadas(sin.plan!, 'viajes').size).toBe(bd.tablas.get('viajes')!.almacen.totalPaginas);
    expect(paginasTocadas(con.plan!, 'viajes').size).toBe(con.paginas.tabla);
  });
});
