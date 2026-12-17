import { comparar, type Valor } from './valores';

/** Dirección de una fila en la tabla. Ver `direccion` en almacen.ts. */
export type Rid = number;

/**
 * Las claves de un índice se pueden repetir. Guardar la pareja (clave, rid) en
 * orden hace única cada entrada, y así el borrado sabe exactamente cuál quitar.
 * Los separadores de los nodos internos son también parejas.
 */
interface Base {
  /** Identidad de la página que ocuparía el nodo. */
  readonly id: number;
  claves: Valor[];
  rids: Rid[];
}

export interface Hoja extends Base {
  readonly esHoja: true;
  siguiente: Hoja | null;
}

/** `hijos[i]` contiene entradas menores que el separador i; `hijos[i + 1]`, iguales o mayores. */
export interface Interno extends Base {
  readonly esHoja: false;
  hijos: Nodo[];
}

export type Nodo = Hoja | Interno;

export interface Limite {
  valor: Valor;
  incluido: boolean;
}

export interface Rango {
  desde: Limite | null;
  hasta: Limite | null;
}

function porDebajo(valor: Valor, limite: Limite): boolean {
  const orden = comparar(valor, limite.valor);
  return orden < 0 || (orden === 0 && limite.incluido);
}

export function enRango(valor: Valor, { desde, hasta }: Rango): boolean {
  if (hasta && !porDebajo(valor, hasta)) return false;
  if (!desde) return true;
  const orden = comparar(valor, desde.valor);
  return orden > 0 || (orden === 0 && desde.incluido);
}

/** Recibe cada nodo que se lee y la posición elegida dentro de él. */
export type Observador = (nodo: Nodo, posicion: number) => void;

export class ArbolB {
  /** Máximo de claves por nodo. Con más, el nodo se divide. */
  readonly orden: number;
  raiz: Nodo;
  altura = 1;
  entradas = 0;
  private siguienteId = 0;
  private readonly minimoHoja: number;
  private readonly minimoInterno: number;

  constructor(orden = 32) {
    if (orden < 3) throw new RangeError('El orden mínimo es 3.');
    this.orden = orden;
    this.minimoHoja = Math.floor((orden + 1) / 2);
    this.minimoInterno = Math.floor(orden / 2);
    this.raiz = this.nuevaHoja([], [], null);
  }

  // ---------- Búsqueda ----------

  /**
   * Recorre en orden las entradas del rango. Baja una sola vez desde la raíz y
   * después avanza por las hojas enlazadas.
   */
  *recorrer({ desde, hasta }: Rango, alLeer?: Observador): Generator<Rid, void, undefined> {
    // Con rid infinito, la pareja cae antes (o después) de todas las repetidas de esa clave.
    const rid = desde?.incluido ? -Infinity : Infinity;
    let nodo = this.raiz;
    while (!nodo.esHoja) {
      const i = desde ? posicionMayor(nodo, desde.valor, rid) : 0;
      alLeer?.(nodo, i);
      nodo = nodo.hijos[i]!;
    }
    let i = desde ? posicionMayor(nodo, desde.valor, rid) : 0;
    let hoja: Hoja | null = nodo;
    while (hoja) {
      alLeer?.(hoja, i);
      for (; i < hoja.claves.length; i++) {
        if (hasta && !porDebajo(hoja.claves[i]!, hasta)) return;
        yield hoja.rids[i]!;
      }
      hoja = hoja.siguiente;
      i = 0;
    }
  }

  // ---------- Inserción ----------

  insertar(clave: Valor, rid: Rid): void {
    const division = this.insertarEn(this.raiz, clave, rid);
    this.entradas++;
    if (!division) return;
    this.raiz = this.nuevoInterno([division.clave], [division.rid], [this.raiz, division.derecha]);
    this.altura++;
  }

  /** Si el nodo rebosa, lo parte y devuelve la mitad derecha para que el padre la enganche. */
  private insertarEn(nodo: Nodo, clave: Valor, rid: Rid): Division | null {
    const i = posicionMayor(nodo, clave, rid);
    if (nodo.esHoja) {
      nodo.claves.splice(i, 0, clave);
      nodo.rids.splice(i, 0, rid);
    } else {
      const division = this.insertarEn(nodo.hijos[i]!, clave, rid);
      if (!division) return null;
      nodo.claves.splice(i, 0, division.clave);
      nodo.rids.splice(i, 0, division.rid);
      nodo.hijos.splice(i + 1, 0, division.derecha);
    }
    return nodo.claves.length > this.orden ? this.dividir(nodo) : null;
  }

  private dividir(nodo: Nodo): Division {
    const mitad = nodo.claves.length >> 1;
    const claves = nodo.claves.splice(mitad);
    const rids = nodo.rids.splice(mitad);
    if (nodo.esHoja) {
      const derecha = this.nuevaHoja(claves, rids, nodo.siguiente);
      nodo.siguiente = derecha;
      return { clave: claves[0]!, rid: rids[0]!, derecha };
    }
    // En un nodo interno la clave central sube al padre; en una hoja se copia.
    const clave = claves.shift()!;
    const rid = rids.shift()!;
    return { clave, rid, derecha: this.nuevoInterno(claves, rids, nodo.hijos.splice(mitad + 1)) };
  }

  // ---------- Borrado ----------

  /** Quita la entrada exacta. Devuelve false si no estaba. */
  borrar(clave: Valor, rid: Rid): boolean {
    if (!this.borrarEn(this.raiz, clave, rid)) return false;
    this.entradas--;
    if (!this.raiz.esHoja && this.raiz.claves.length === 0) {
      this.raiz = this.raiz.hijos[0]!;
      this.altura--;
    }
    return true;
  }

  private borrarEn(nodo: Nodo, clave: Valor, rid: Rid): boolean {
    const i = posicionMayor(nodo, clave, rid);
    if (nodo.esHoja) {
      if (i === 0 || nodo.rids[i - 1] !== rid || comparar(nodo.claves[i - 1]!, clave) !== 0) return false;
      nodo.claves.splice(i - 1, 1);
      nodo.rids.splice(i - 1, 1);
      return true;
    }
    if (!this.borrarEn(nodo.hijos[i]!, clave, rid)) return false;
    if (nodo.hijos[i]!.claves.length < this.minimo(nodo.hijos[i]!)) this.reequilibrar(nodo, i);
    return true;
  }

  /** El hijo i se ha quedado corto: pide una entrada a un hermano o se funde con él. */
  private reequilibrar(padre: Interno, i: number): void {
    const izquierdo = padre.hijos[i - 1];
    const derecho = padre.hijos[i + 1];
    if (izquierdo && izquierdo.claves.length > this.minimo(izquierdo)) this.prestarDeIzquierda(padre, i);
    else if (derecho && derecho.claves.length > this.minimo(derecho)) this.prestarDeDerecha(padre, i);
    else this.fundir(padre, izquierdo ? i - 1 : i);
  }

  private prestarDeIzquierda(padre: Interno, i: number): void {
    const origen = padre.hijos[i - 1]!;
    const destino = padre.hijos[i]!;
    const clave = origen.claves.pop()!;
    const rid = origen.rids.pop()!;
    if (destino.esHoja) {
      destino.claves.unshift(clave);
      destino.rids.unshift(rid);
    } else {
      // Entre internos la entrada gira a través del padre: baja su separador y sube la del hermano.
      destino.claves.unshift(padre.claves[i - 1]!);
      destino.rids.unshift(padre.rids[i - 1]!);
      destino.hijos.unshift((origen as Interno).hijos.pop()!);
    }
    padre.claves[i - 1] = clave;
    padre.rids[i - 1] = rid;
  }

  private prestarDeDerecha(padre: Interno, i: number): void {
    const origen = padre.hijos[i + 1]!;
    const destino = padre.hijos[i]!;
    const clave = origen.claves.shift()!;
    const rid = origen.rids.shift()!;
    if (destino.esHoja) {
      destino.claves.push(clave);
      destino.rids.push(rid);
      padre.claves[i] = origen.claves[0]!;
      padre.rids[i] = origen.rids[0]!;
    } else {
      destino.claves.push(padre.claves[i]!);
      destino.rids.push(padre.rids[i]!);
      destino.hijos.push((origen as Interno).hijos.shift()!);
      padre.claves[i] = clave;
      padre.rids[i] = rid;
    }
  }

  /** Vuelca hijos[i + 1] en hijos[i] y quita el separador que había entre ambos. */
  private fundir(padre: Interno, i: number): void {
    const izquierdo = padre.hijos[i]!;
    const derecho = padre.hijos[i + 1]!;
    const [clave] = padre.claves.splice(i, 1);
    const [rid] = padre.rids.splice(i, 1);
    padre.hijos.splice(i + 1, 1);
    if (izquierdo.esHoja) {
      izquierdo.siguiente = (derecho as Hoja).siguiente;
    } else {
      izquierdo.claves.push(clave!);
      izquierdo.rids.push(rid!);
      izquierdo.hijos.push(...(derecho as Interno).hijos);
    }
    izquierdo.claves.push(...derecho.claves);
    izquierdo.rids.push(...derecho.rids);
  }

  // ---------- Inspección ----------

  /** Nodos por nivel, de la raíz a las hojas y de izquierda a derecha. */
  niveles(): Nodo[][] {
    const niveles: Nodo[][] = [[this.raiz]];
    for (;;) {
      const siguientes = niveles.at(-1)!.flatMap((nodo) => (nodo.esHoja ? [] : nodo.hijos));
      if (siguientes.length === 0) return niveles;
      niveles.push(siguientes);
    }
  }

  /** Lanza si se ha roto alguna propiedad del árbol. Lo usan las pruebas tras cada tanda de cambios. */
  comprobar(): void {
    const exigir = (condicion: boolean, mensaje: string): void => {
      if (!condicion) throw new Error(`Árbol B+ corrupto: ${mensaje}`);
    };
    const hojas: Hoja[] = [];
    let entradas = 0;

    const visitar = (nodo: Nodo, nivel: number, minimo: Pareja | null, maximo: Pareja | null): void => {
      const n = nodo.claves.length;
      exigir(nodo.rids.length === n, 'cada clave lleva su rid');
      exigir(n <= this.orden, 'un nodo rebosa');
      if (nodo !== this.raiz) exigir(n >= this.minimo(nodo), 'un nodo está por debajo del mínimo');
      for (let i = 0; i < n; i++) {
        const pareja: Pareja = [nodo.claves[i]!, nodo.rids[i]!];
        if (i > 0) exigir(compararParejas([nodo.claves[i - 1]!, nodo.rids[i - 1]!], pareja) < 0, 'claves desordenadas');
        if (minimo) exigir(compararParejas(minimo, pareja) <= 0, 'clave por debajo de su separador');
        if (maximo) exigir(compararParejas(pareja, maximo) < 0, 'clave por encima de su separador');
      }
      if (nodo.esHoja) {
        exigir(nivel === this.altura, 'hojas a distinta profundidad');
        hojas.push(nodo);
        entradas += n;
        return;
      }
      exigir(n >= 1 && nodo.hijos.length === n + 1, 'un nodo interno con n claves tiene n + 1 hijos');
      nodo.hijos.forEach((hijo, i) => {
        visitar(
          hijo, nivel + 1,
          i > 0 ? [nodo.claves[i - 1]!, nodo.rids[i - 1]!] : minimo,
          i < n ? [nodo.claves[i]!, nodo.rids[i]!] : maximo,
        );
      });
    };

    visitar(this.raiz, 1, null, null);
    exigir(entradas === this.entradas, 'el recuento de entradas no cuadra');
    hojas.forEach((hoja, i) => exigir(hoja.siguiente === (hojas[i + 1] ?? null), 'hojas mal enlazadas'));
  }

  private minimo(nodo: Nodo): number {
    return nodo.esHoja ? this.minimoHoja : this.minimoInterno;
  }

  private nuevaHoja(claves: Valor[], rids: Rid[], siguiente: Hoja | null): Hoja {
    return { esHoja: true, id: this.siguienteId++, claves, rids, siguiente };
  }

  private nuevoInterno(claves: Valor[], rids: Rid[], hijos: Nodo[]): Interno {
    return { esHoja: false, id: this.siguienteId++, claves, rids, hijos };
  }
}

type Pareja = [clave: Valor, rid: Rid];

interface Division {
  clave: Valor;
  rid: Rid;
  derecha: Nodo;
}

function compararParejas(a: Pareja, b: Pareja): number {
  return comparar(a[0], b[0]) || a[1] - b[1];
}

/** Búsqueda binaria: primera posición cuya pareja es mayor que (clave, rid). */
function posicionMayor(nodo: Nodo, clave: Valor, rid: Rid): number {
  let bajo = 0;
  let alto = nodo.claves.length;
  while (bajo < alto) {
    const medio = (bajo + alto) >> 1;
    const orden = comparar(nodo.claves[medio]!, clave) || nodo.rids[medio]! - rid;
    if (orden <= 0) bajo = medio + 1;
    else alto = medio;
  }
  return bajo;
}
