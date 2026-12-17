import { Almacen, BYTES_PAGINA, bytesFila } from './almacen';
import { ArbolB, type Rid } from './arbol-b';
import { ErrorSql, sugerencia, type Tramo } from './errores';
import { calcularEstadisticas, calcularIndice, type Estadisticas } from './estadisticas';
import type { Fila, Tipo, Valor } from './valores';

export interface ColumnaTabla {
  nombre: string;
  tipo: Tipo;
  obligatoria: boolean;
}

export interface Indice {
  nombre: string;
  columna: number;
  /** El de la clave primaria no se puede quitar. */
  primario: boolean;
  arbol: ArbolB;
}

/** Filas, índices y estadísticas de una tabla. Aquí se garantiza que los tres van a la par. */
export class Tabla {
  readonly almacen = new Almacen();
  readonly indices = new Map<string, Indice>();
  private estadistica: Estadisticas | null = null;
  private cambios = 0;

  constructor(
    readonly nombre: string,
    readonly columnas: readonly ColumnaTabla[],
    readonly clavePrimaria: number | null,
  ) {
    if (clavePrimaria !== null) {
      this.indices.set(`${nombre}_pk`, { nombre: `${nombre}_pk`, columna: clavePrimaria, primario: true, arbol: new ArbolB() });
    }
  }

  posicion(columna: string, tramo: Tramo | null = null): number {
    const i = this.columnas.findIndex((c) => c.nombre === columna);
    if (i < 0) {
      const nombres = this.columnas.map((c) => c.nombre);
      throw new ErrorSql(`La tabla ${this.nombre} no tiene la columna «${columna}».${sugerencia(columna, nombres)}`, tramo);
    }
    return i;
  }

  // ---------- Índices ----------

  crearIndice(nombre: string, columna: number): Indice {
    const indice: Indice = { nombre, columna, primario: false, arbol: new ArbolB() };
    for (const [rid, fila] of this.almacen.todas()) anotar(indice, fila, rid);
    this.indices.set(nombre, indice);
    this.estadistica?.indices.set(nombre, calcularIndice(indice));
    return indice;
  }

  quitarIndice(nombre: string): void {
    this.indices.delete(nombre);
    this.estadistica?.indices.delete(nombre);
  }

  // ---------- Filas. Quien llama ya ha validado tipos y claves ----------

  insertar(fila: Fila): void {
    const rid = this.almacen.insertar(fila);
    for (const indice of this.indices.values()) anotar(indice, fila, rid);
    this.cambios++;
  }

  borrar(rid: Rid, fila: Fila): void {
    for (const indice of this.indices.values()) tachar(indice, fila, rid);
    this.almacen.borrar(rid);
    this.cambios++;
  }

  reemplazar(rid: Rid, vieja: Fila, nueva: Fila): void {
    const destino = this.almacen.reemplazar(rid, nueva);
    for (const indice of this.indices.values()) {
      if (destino === rid && vieja[indice.columna] === nueva[indice.columna]) continue;
      tachar(indice, vieja, rid);
      anotar(indice, nueva, destino);
    }
    this.cambios++;
  }

  comprobarTamano(fila: Fila): void {
    const bytes = bytesFila(fila);
    if (bytes > BYTES_PAGINA) {
      throw new ErrorSql(`La fila ocupa ${bytes} bytes y en una página de ${this.nombre} caben ${BYTES_PAGINA}.`);
    }
  }

  /** Dirección de la fila con esa clave primaria, si existe. */
  buscarClave(clave: Valor): Rid | undefined {
    const { arbol } = this.indices.get(`${this.nombre}_pk`)!;
    const limite = { valor: clave, incluido: true };
    for (const rid of arbol.recorrer({ desde: limite, hasta: limite })) return rid;
    return undefined;
  }

  // ---------- Estadísticas ----------

  /** Se recalculan solas cuando ha cambiado más de una décima parte de la tabla. */
  estadisticas(): Estadisticas {
    if (!this.estadistica || this.cambios > 50 + this.estadistica.filas / 10) {
      this.estadistica = calcularEstadisticas(this);
      this.cambios = 0;
    }
    return this.estadistica;
  }
}

/** Los NULL no se indexan: ninguna igualdad ni rango puede devolverlos. */
function anotar({ arbol, columna }: Indice, fila: Fila, rid: Rid): void {
  const clave = fila[columna]!;
  if (clave !== null) arbol.insertar(clave, rid);
}

function tachar({ arbol, columna }: Indice, fila: Fila, rid: Rid): void {
  const clave = fila[columna]!;
  if (clave !== null) arbol.borrar(clave, rid);
}
