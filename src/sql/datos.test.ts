import { describe, expect, it } from 'vitest';
import { CONSULTAS } from './consultas';
import { crearBaseDeEjemplo } from './datos';
import { recorrerPlan } from './motor/plan';

describe('datos de ejemplo', () => {
  const bd = crearBaseDeEjemplo();

  it('salen siempre iguales', () => {
    const sql = 'SELECT COUNT(*), SUM(tarjeta), SUM(minutos), MIN(fecha), MAX(fecha) FROM viajes';
    const resumen = bd.ejecutar(sql).filas;
    expect(resumen[0]![0]).toBe(20_000);
    expect(crearBaseDeEjemplo().ejecutar(sql).filas).toEqual(resumen);
  });

  it('todos los viajes tienen su tarjeta, su línea y su parada', () => {
    expect(bd.ejecutar(`SELECT COUNT(*) FROM viajes v JOIN tarjetas t ON t.id = v.tarjeta
      JOIN lineas l ON l.id = v.linea JOIN paradas p ON p.id = v.parada`).filas).toEqual([[20_000]]);
  });

  it.each(CONSULTAS.map((c) => [c.nombre, c.sql]))('la consulta «%s» devuelve filas', (_, sql) => {
    expect(bd.ejecutar(sql).filas.length).toBeGreaterThan(0);
  });

  it('los ejemplos enseñan lo que prometen', () => {
    const tipos = (i: number) => recorrerPlan(bd.ejecutar(CONSULTAS[i]!.sql).plan!).map((n) => n.tipo);
    expect(tipos(0)).toContain('indice');
    expect(tipos(2)).toContain('bucleIndice');
    expect(tipos(3)).toContain('hash');
    expect(tipos(5)).toContain('tabla');
  });
});
