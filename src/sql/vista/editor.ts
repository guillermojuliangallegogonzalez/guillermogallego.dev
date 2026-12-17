import { RESERVADAS } from '../motor/lexico';
import type { Tramo } from '../motor/errores';
import { crear } from './comun';

const PIEZAS = /(--[^\n]*)|('(?:[^']|'')*'?)|("[^"]*"?|[\p{L}_][\p{L}\p{N}_]*)|(\d+(?:\.\d+)?)|[^]/gu;
const AGREGADOS = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX']);

/**
 * Área de texto normal con una copia coloreada debajo. La copia marca el alto de
 * la rejilla y el área lo rellena, así que nunca hay barra de desplazamiento que
 * pueda descuadrar una sobre otra.
 */
export class Editor {
  constructor(
    private readonly area: HTMLTextAreaElement,
    private readonly copia: HTMLElement,
    alEscribir: () => void,
    alLanzar: () => void,
  ) {
    area.addEventListener('input', () => {
      this.pintar();
      alEscribir();
    });
    area.addEventListener('keydown', (evento) => {
      if (evento.key !== 'Enter' || !(evento.ctrlKey || evento.metaKey)) return;
      evento.preventDefault();
      alLanzar();
    });
  }

  get texto(): string {
    return this.area.value;
  }

  set texto(sql: string) {
    this.area.value = sql;
    this.pintar();
  }

  /** Subraya el tramo con el error, si lo hay. */
  pintar(error: Tramo | null = null): void {
    const sql = this.area.value;
    const partes = error
      ? [...colorear(sql.slice(0, error.inicio)), crear('mark', {}, ...colorear(sql.slice(error.inicio, error.fin))), ...colorear(sql.slice(error.fin))]
      : colorear(sql);
    // Sin este salto final, la última línea vacía no ocuparía sitio en la copia.
    this.copia.replaceChildren(...partes, '\n');
    this.area.setAttribute('aria-invalid', String(error !== null));
  }
}

function colorear(sql: string): (Node | string)[] {
  const salida: (Node | string)[] = [];
  for (const [pieza, comentario, texto, palabra, numero] of sql.matchAll(PIEZAS)) {
    if (comentario) salida.push(crear('span', { class: 'comentario' }, pieza));
    else if (texto || numero) salida.push(crear('span', { class: 'literal' }, pieza));
    else if (palabra && (RESERVADAS.has(palabra.toUpperCase()) || AGREGADOS.has(palabra.toUpperCase()))) {
      salida.push(crear('span', { class: 'reservada' }, pieza));
    } else salida.push(pieza);
  }
  return salida;
}
