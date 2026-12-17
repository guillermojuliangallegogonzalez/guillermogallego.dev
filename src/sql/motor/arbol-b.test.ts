import { describe, expect, it } from 'vitest';
import { ArbolB, type Nodo, type Rango } from './arbol-b';
import { Azar } from './azar';
import type { Valor } from './valores';

const TODO: Rango = { desde: null, hasta: null };
const igual = (valor: Valor): Rango => ({ desde: { valor, incluido: true }, hasta: { valor, incluido: true } });

/** Referencia sencilla: un Map de rid a clave que se filtra y ordena entero en cada consulta. */
function enReferencia(referencia: Map<number, number>, { desde, hasta }: Rango): number[] {
  return [...referencia]
    .filter(([, c]) => !desde || (desde.incluido ? c >= (desde.valor as number) : c > (desde.valor as number)))
    .filter(([, c]) => !hasta || (hasta.incluido ? c <= (hasta.valor as number) : c < (hasta.valor as number)))
    .sort(([r1, c1], [r2, c2]) => c1 - c2 || r1 - r2)
    .map(([rid]) => rid);
}

describe('árbol B+', () => {
  it.each([3, 4, 5, 8, 32])('con orden %i se comporta como un Map tras miles de cambios al azar', (orden) => {
    const azar = new Azar(orden * 101);
    const arbol = new ArbolB(orden);
    const referencia = new Map<number, number>();

    for (let paso = 0; paso < 4000; paso++) {
      // Primero domina la inserción y luego el borrado, para que el árbol crezca y encoja.
      const insertar = azar.siguiente() < (paso < 2000 ? 0.7 : 0.3);
      const rid = azar.entero(0, 1500);
      const clave = referencia.get(rid);
      if (insertar && clave === undefined) {
        const nueva = azar.entero(0, 200);
        arbol.insertar(nueva, rid);
        referencia.set(rid, nueva);
      } else if (!insertar && clave !== undefined) {
        expect(arbol.borrar(clave, rid)).toBe(true);
        referencia.delete(rid);
      }
      if (paso % 20 === 0) {
        arbol.comprobar();
        const limite = () => (azar.siguiente() < 0.15 ? null : { valor: azar.entero(-5, 205), incluido: azar.siguiente() < 0.5 });
        const rango = { desde: limite(), hasta: limite() };
        expect([...arbol.recorrer(rango)]).toEqual(enReferencia(referencia, rango));
      }
    }
    expect(arbol.entradas).toBe(referencia.size);
    expect([...arbol.recorrer(TODO)]).toEqual(enReferencia(referencia, TODO));
  });

  it('se puede vaciar por completo y volver a llenar', () => {
    const arbol = new ArbolB(4);
    for (let i = 0; i < 500; i++) arbol.insertar(i % 50, i);
    expect(arbol.altura).toBeGreaterThan(3);
    for (let i = 499; i >= 0; i--) {
      expect(arbol.borrar(i % 50, i)).toBe(true);
      arbol.comprobar();
    }
    expect([arbol.entradas, arbol.altura]).toEqual([0, 1]);
    arbol.insertar('a', 1);
    expect([...arbol.recorrer(TODO)]).toEqual([1]);
  });

  it('no borra lo que no está, aunque exista la clave con otra fila', () => {
    const arbol = new ArbolB(4);
    arbol.insertar(7, 1);
    expect(arbol.borrar(7, 2)).toBe(false);
    expect(arbol.borrar(8, 1)).toBe(false);
    expect(arbol.entradas).toBe(1);
  });

  it('encuentra todas las repetidas aunque ocupen varias hojas', () => {
    const arbol = new ArbolB(4);
    for (let i = 0; i < 300; i++) arbol.insertar(i % 3, i);
    expect([...arbol.recorrer(igual(1))]).toEqual(Array.from({ length: 100 }, (_, i) => i * 3 + 1));
  });

  it('una búsqueda visita un nodo por nivel y sigue por hojas contiguas', () => {
    const arbol = new ArbolB(8);
    for (let i = 0; i < 5000; i++) arbol.insertar(i, i);
    const visitados: Nodo[] = [];
    const rango = { desde: { valor: 1234, incluido: true }, hasta: { valor: 1260, incluido: true } };
    expect([...arbol.recorrer(rango, (nodo) => visitados.push(nodo))]).toHaveLength(27);
    expect(visitados.filter((n) => !n.esHoja)).toHaveLength(arbol.altura - 1);

    const hojas = visitados.filter((n) => n.esHoja);
    for (let i = 1; i < hojas.length; i++) expect(hojas[i - 1]!.siguiente).toBe(hojas[i]);
  });
});
