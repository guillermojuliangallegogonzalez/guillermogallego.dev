import type { Paso, Recorrido } from '../motor/almacen';
import { enRango, type Rango } from '../motor/arbol-b';
import type { Valor } from '../motor/valores';
import { crear, plural } from './comun';

/** Lista con lo que el motor ha comparado en cada nivel del árbol al bajar. */
export function pintarPasos(lista: HTMLElement, { rango, pasos }: Recorrido): void {
  const internos = pasos.filter((p) => !p.esHoja);
  const hojas = pasos.filter((p) => p.esHoja);
  lista.replaceChildren(
    ...internos.map((paso, i) => crear('li', {},
      crear('strong', {}, i === 0 ? 'Raíz' : `Nivel ${i + 1}`),
      ventanaInterna(paso, rango),
      crear('span', { class: 'explicado' }, `Baja por el hijo ${paso.posicion + 1} de ${paso.claves.length + 1}`),
    )),
    crear('li', {},
      crear('strong', {}, internos.length === 0 ? 'Raíz y hoja' : 'Hoja'),
      ventanaHoja(hojas[0]!, rango),
      crear('span', { class: 'explicado' }, resumenHojas(hojas, rango)),
    ),
  );
}

/** Claves alrededor del punto por el que se baja, con el valor buscado en su hueco. */
function ventanaInterna({ claves, posicion }: Paso, { desde }: Rango): HTMLElement {
  const vecinas = claves.some((c) => typeof c === 'string') ? 1 : 2;
  const antes = claves.slice(Math.max(0, posicion - vecinas), posicion);
  const despues = claves.slice(posicion, posicion + vecinas);
  return crear('span', { class: 'claves', translate: 'no' },
    posicion > vecinas && puntos(),
    ...antes.map((c) => clave(c)),
    clave(desde ? desde.valor : 'inicio', true),
    ...despues.map((c) => clave(c)),
    posicion + vecinas < claves.length && puntos(),
  );
}

function ventanaHoja({ claves, posicion }: Paso, rango: Rango): HTMLElement {
  const visibles = claves.some((c) => typeof c === 'string') ? 2 : 4;
  const desde = Math.max(0, posicion - 1);
  const hasta = posicion + visibles;
  return crear('span', { class: 'claves', translate: 'no' },
    desde > 0 && puntos(),
    ...claves.slice(desde, hasta).map((c) => clave(c, enRango(c, rango))),
    hasta < claves.length && puntos(),
  );
}

function resumenHojas(hojas: readonly Paso[], rango: Rango): string {
  const coinciden = hojas.reduce((n, hoja) => n + hoja.claves.filter((c) => enRango(c, rango)).length, 0);
  if (coinciden === 0) return 'Aquí tendría que estar, pero no está';
  const total = plural(coinciden, 'entrada coincide', 'entradas coinciden');
  return hojas.length === 1 ? total : `${total}, siguiendo ${hojas.length} hojas enlazadas`;
}

const clave = (valor: Valor, encendida = false): HTMLElement =>
  crear('span', encendida ? { class: 'encendida' } : {}, String(valor));

const puntos = (): HTMLElement => crear('span', { class: 'puntos', 'aria-hidden': 'true' }, '…');
