import { recorrerPlan, type Nodo, type NodoIndice } from '../motor/plan';
import { contar, crear } from './comun';

/** Pinta el plan como lista anidada: cada operador recibe las filas de los que cuelgan de él. */
export function pintarPlan(contenedor: HTMLElement, plan: Nodo, ejecutado: boolean, verArbol: (nodo: NodoIndice) => void): void {
  const variosIndices = ejecutado && recorrerPlan(plan).filter((n) => n.tipo === 'indice').length > 1;

  const rama = (nodo: Nodo): HTMLElement => {
    const { medida } = nodo;
    const paginas = medida.paginasIndice + medida.paginasTabla;
    const cifra = (nombre: string, valor: string, clase = ''): HTMLElement =>
      crear('div', clase ? { class: clase } : {}, crear('dt', {}, nombre), crear('dd', {}, valor));

    const textos = crear('div', { class: 'operacion' },
      crear('strong', {}, nodo.titulo),
      ...nodo.detalles.filter(Boolean).map((d) => crear('p', { class: 'detalle', translate: 'no' }, d)),
      ...alternativas(nodo),
    );
    if (variosIndices && nodo.tipo === 'indice' && medida.recorridos.length > 0) {
      const boton = crear('button', { type: 'button', class: 'boton suave chico' }, 'Ver su árbol');
      boton.addEventListener('click', () => verArbol(nodo));
      textos.append(boton);
    }
    return crear('li', {},
      crear('div', { class: nodo.tipo === 'indice' ? 'nodo con-indice' : 'nodo' }, textos,
        crear('dl', {},
          cifra('Filas estimadas', contar(nodo.filasEstimadas)),
          cifra('Filas reales', ejecutado ? contar(medida.filas) : 'sin ejecutar'),
          cifra('Páginas leídas', ejecutado ? contar(paginas) : 'sin ejecutar', paginas > 0 ? 'lee' : ''),
        )),
      nodo.hijos.length > 0 && crear('ul', {}, ...nodo.hijos.map(rama)),
    );
  };
  contenedor.replaceChildren(crear('ul', { class: 'raiz' }, rama(plan)));
}

function alternativas(nodo: Nodo): HTMLElement[] {
  if (nodo.tipo !== 'tabla' && nodo.tipo !== 'indice') return [];
  return nodo.alternativas.map(({ indice, coste }) => crear('p', {},
    `Descartó ${indice ? `el índice ${indice}` : 'leer la tabla entera'}: coste estimado ${contar(coste)} frente a ${contar(nodo.coste)}.`));
}
