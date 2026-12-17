import type { Nodo, Rango, Rid } from './arbol-b';
import type { Fila, Valor } from './valores';

/** Páginas pequeñas a propósito: con 20.000 filas ya se nota cuántas se leen. */
export const BYTES_PAGINA = 1024;
const CABECERA_FILA = 4;
/** Una fila ocupa al menos su cabecera, así que nunca caben 1024 en una página. */
const FILAS_MAXIMAS = 1024;

export const direccion = (pagina: number, ranura: number): Rid => pagina * FILAS_MAXIMAS + ranura;
export const paginaDe = (rid: Rid): number => Math.floor(rid / FILAS_MAXIMAS);
export const ranuraDe = (rid: Rid): number => rid % FILAS_MAXIMAS;

/** Un nodo visitado al bajar por un índice, con sus claves tal como estaban en ese momento. */
export interface Paso {
  nodo: number;
  claves: Valor[];
  /** En un nodo interno, hijo por el que baja; en una hoja, primera entrada que interesa. */
  posicion: number;
  esHoja: boolean;
}

export interface Recorrido {
  rango: Rango;
  pasos: Paso[];
}

/** Búsquedas por índice que se guardan para poder dibujarlas; las demás solo se cuentan. */
const RECORRIDOS_GUARDADOS = 60;

/**
 * Lo que ha hecho de verdad un operador del plan. Cada acceso a una página suma
 * uno aunque ya se hubiera leído antes: el motor no simula una caché.
 */
export class Medida {
  filas = 0;
  examinadas = 0;
  busquedas = 0;
  paginasIndice = 0;
  paginasTabla = 0;
  /** Páginas distintas de la tabla que se han tocado. */
  readonly tocadas = new Set<number>();
  readonly recorridos: Recorrido[] = [];

  empezarBusqueda(rango: Rango): void {
    this.busquedas++;
    if (this.recorridos.length < RECORRIDOS_GUARDADOS) this.recorridos.push({ rango, pasos: [] });
  }

  leerNodo(nodo: Nodo, posicion: number): void {
    this.paginasIndice++;
    if (this.busquedas <= RECORRIDOS_GUARDADOS) {
      this.recorridos.at(-1)?.pasos.push({ nodo: nodo.id, claves: nodo.claves.slice(), posicion, esHoja: nodo.esHoja });
    }
  }

  leerPagina(pagina: number): void {
    this.paginasTabla++;
    this.tocadas.add(pagina);
  }
}

interface Pagina {
  filas: (Fila | null)[];
  libres: number;
}

/** Filas sin orden repartidas en páginas de tamaño fijo. */
export class Almacen {
  private readonly paginas: Pagina[] = [];
  /** Páginas que han perdido filas y quizá admitan una nueva. */
  private readonly conHueco = new Set<number>();
  filas = 0;

  get totalPaginas(): number {
    return this.paginas.length;
  }

  /** La fila tiene que caber en una página: lo comprueba antes la tabla. */
  insertar(fila: Fila): Rid {
    const bytes = bytesFila(fila);
    const numero = this.paginaConSitio(bytes);
    const pagina = this.paginas[numero]!;
    const hueco = pagina.filas.indexOf(null);
    const ranura = hueco < 0 ? pagina.filas.length : hueco;
    pagina.filas[ranura] = fila;
    pagina.libres -= bytes;
    this.filas++;
    return direccion(numero, ranura);
  }

  borrar(rid: Rid): void {
    const pagina = this.paginas[paginaDe(rid)]!;
    pagina.libres += bytesFila(pagina.filas[ranuraDe(rid)]!);
    pagina.filas[ranuraDe(rid)] = null;
    this.conHueco.add(paginaDe(rid));
    this.filas--;
  }

  /** Cambia la fila en su sitio si cabe; si no, la muda de página. Devuelve dónde ha quedado. */
  reemplazar(rid: Rid, fila: Fila): Rid {
    const pagina = this.paginas[paginaDe(rid)]!;
    const libres = pagina.libres + bytesFila(pagina.filas[ranuraDe(rid)]!) - bytesFila(fila);
    if (libres >= 0) {
      pagina.filas[ranuraDe(rid)] = fila;
      pagina.libres = libres;
      return rid;
    }
    const nuevo = this.insertar(fila);
    this.borrar(rid);
    return nuevo;
  }

  /** Lee una página entera. Es la única puerta de entrada a los datos durante una consulta. */
  leerPagina(numero: number, medida: Medida): readonly (Fila | null)[] {
    medida.leerPagina(numero);
    return this.paginas[numero]!.filas;
  }

  /** Para construir índices y estadísticas. No cuenta como lectura de una consulta. */
  *todas(): Generator<[Rid, Fila], void, undefined> {
    for (let p = 0; p < this.paginas.length; p++) {
      const { filas } = this.paginas[p]!;
      for (let r = 0; r < filas.length; r++) {
        const fila = filas[r];
        if (fila) yield [direccion(p, r), fila];
      }
    }
  }

  private paginaConSitio(bytes: number): number {
    const cabe = (numero: number): boolean => (this.paginas[numero]?.libres ?? -1) >= bytes;
    for (const numero of this.conHueco) {
      if (cabe(numero)) return numero;
      this.conHueco.delete(numero);
    }
    const ultima = this.paginas.length - 1;
    if (cabe(ultima)) return ultima;
    this.paginas.push({ filas: [], libres: BYTES_PAGINA });
    return ultima + 1;
  }
}

/** Lo que ocuparía la fila en disco: números de 8 bytes y textos en UTF-8 con 2 de longitud. */
export function bytesFila(fila: Fila): number {
  let bytes = CABECERA_FILA;
  for (const valor of fila) {
    if (typeof valor === 'number') bytes += 8;
    else if (typeof valor === 'string') bytes += 2 + bytesTexto(valor);
    else bytes += 1;
  }
  return bytes;
}

function bytesTexto(texto: string): number {
  let bytes = texto.length;
  for (let i = 0; i < texto.length; i++) {
    const codigo = texto.charCodeAt(i);
    if (codigo > 0x7ff) bytes += codigo >= 0xd800 && codigo <= 0xdfff ? 1 : 2;
    else if (codigo > 0x7f) bytes += 1;
  }
  return bytes;
}
