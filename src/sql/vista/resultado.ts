import type { BaseDatos, Resultado } from '../motor/base-datos';
import type { Valor } from '../motor/valores';
import { contar, crear } from './comun';

const FILAS_VISIBLES = 100;

export function pintarResultado(contenedor: HTMLElement, { columnas, filas, mensaje }: Resultado): void {
  if (columnas.length === 0) {
    contenedor.replaceChildren(crear('p', { class: 'aviso' }, `${mensaje}.`));
    return;
  }
  if (filas.length === 0) {
    contenedor.replaceChildren(crear('p', { class: 'aviso' }, 'Ninguna fila cumple las condiciones.'));
    return;
  }
  const numericas = columnas.map((_, c) => filas.some((f) => typeof f[c] === 'number'));
  const clase = (c: number): Record<string, string> => (numericas[c] ? { class: 'numero' } : {});
  contenedor.replaceChildren(
    crear('table', { translate: 'no' },
      crear('caption', { class: 'oculto' }, 'Resultado de la consulta'),
      crear('thead', {}, crear('tr', {}, ...columnas.map((nombre, c) => crear('th', { scope: 'col', ...clase(c) }, nombre)))),
      crear('tbody', {}, ...filas.slice(0, FILAS_VISIBLES).map((fila) =>
        crear('tr', {}, ...fila.map((valor, c) => crear('td', valor === null ? { class: 'nulo' } : clase(c), escribirValor(valor)))))),
    ),
  );
  if (filas.length > FILAS_VISIBLES) {
    contenedor.append(crear('p', { class: 'aviso' }, `Se muestran ${FILAS_VISIBLES} de ${contar(filas.length)} filas.`));
  }
}

/** Con punto decimal, como se escribiría en SQL, y sin la cola de error de la coma flotante. */
function escribirValor(valor: Valor): string {
  if (valor === null) return 'NULL';
  if (typeof valor === 'number') return String(Math.round(valor * 1e4) / 1e4);
  if (typeof valor === 'boolean') return valor ? 'TRUE' : 'FALSE';
  return valor;
}

export function pintarEsquema(contenedor: HTMLElement, bd: BaseDatos): void {
  contenedor.replaceChildren(...[...bd.tablas.values()].map((tabla) => crear('div', {},
    crear('p', {}, crear('strong', { translate: 'no' }, tabla.nombre), ` ${contar(tabla.almacen.filas)} filas en ${contar(tabla.almacen.totalPaginas)} páginas`),
    crear('p', { class: 'detalle', translate: 'no' }, tabla.columnas.map((c) => `${c.nombre} ${c.tipo}`).join(', ')),
    crear('p', { class: 'detalle', translate: 'no' }, `Índices: ${[...tabla.indices.keys()].join(', ') || 'ninguno'}`),
  )));
}
