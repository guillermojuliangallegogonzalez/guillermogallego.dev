import { Medida } from './almacen';
import type { Rid } from './arbol-b';
import { analizar } from './analizador';
import type { CreateIndex, CreateTable, Delete, Insert, Nombre, Sentencia, Update } from './ast';
import { buscarTabla, planificarSelect } from './consulta';
import { COSTE_FILA } from './costes';
import { ErrorSql, sugerencia, type Tramo } from './errores';
import { acceder, ejecutar, Freno } from './ejecutor';
import { compilar, compilarCondicion, type Ambito } from './expresiones';
import { describirPlan, recorrerPlan, type Nodo, type NodoAcceso, type NodoModificar } from './plan';
import { planificarAcceso, type OpcionesPlan } from './planificador';
import { Tabla, type ColumnaTabla } from './tabla';
import { escribir } from './texto';
import { literal, type Fila, type Tipo, type Valor } from './valores';

export interface Resultado {
  clase: 'filas' | 'cambio' | 'esquema' | 'explicacion';
  columnas: string[];
  filas: Fila[];
  /** Frase para quien ha lanzado la sentencia. */
  mensaje: string;
  plan: Nodo | null;
  /** Páginas leídas por todos los operadores del plan. */
  paginas: { indice: number; tabla: number; total: number };
}

export interface Opciones extends OpcionesPlan {
  /** Filas intermedias que puede procesar un SELECT antes de pararse. Sin límite si no se indica. */
  maximoPasos?: number;
}

/** Todas las tablas viven en memoria: al recargar la página se pierden los cambios. */
export class BaseDatos {
  readonly tablas = new Map<string, Tabla>();

  /** Analiza, planifica y ejecuta una sentencia. Lanza ErrorSql si algo no encaja. */
  ejecutar(sql: string, opciones: Opciones = {}): Resultado {
    return this.despachar(analizar(sql), opciones);
  }

  /** Carga muchas filas sin pasar por SQL, con las mismas comprobaciones que INSERT. */
  cargar(tabla: string, filas: Iterable<Fila>): void {
    this.insertar(buscarTabla(this.tablas, tabla, { inicio: 0, fin: 0 }), filas);
  }

  private despachar(s: Sentencia, opciones: Opciones): Resultado {
    switch (s.clase) {
      case 'select': {
        const { columnas, plan } = planificarSelect(s, this.tablas, opciones);
        const filas = Array.from(ejecutar(plan, new Freno(opciones.maximoPasos)), (tupla) => tupla[0]!);
        return { clase: 'filas', columnas, filas, mensaje: contar(filas.length, 'fila', 'filas'), plan, paginas: sumarPaginas(plan) };
      }
      case 'explain': {
        const plan = s.sentencia.clase === 'select'
          ? planificarSelect(s.sentencia, this.tablas, opciones).plan
          : this.planificarCambio(s.sentencia, opciones).plan;
        const filas = describirPlan(plan).map((linea) => [linea]);
        return { clase: 'explicacion', columnas: ['plan'], filas, mensaje: 'Plan calculado sin ejecutar la consulta', plan, paginas: sumarPaginas(plan) };
      }
      case 'insert': return this.insert(s);
      case 'update': return this.update(s, opciones);
      case 'delete': return this.delete(s, opciones);
      case 'createTable': return this.createTable(s);
      case 'createIndex': return this.createIndex(s);
      case 'dropIndex': return this.dropIndex(s.indice);
      case 'dropTable':
        buscarTabla(this.tablas, s.tabla.texto, s.tabla.tramo);
        this.tablas.delete(s.tabla.texto);
        return esquema(`Tabla ${s.tabla.texto} borrada`);
    }
  }

  // ---------- Datos ----------

  private insert({ tabla: nombre, columnas, filas }: Insert): Resultado {
    const tabla = buscarTabla(this.tablas, nombre.texto, nombre.tramo);
    const destino = columnas ? posicionesUnicas(tabla, columnas) : tabla.columnas.map((_, i) => i);
    const nuevas = filas.map(({ valores, tramo }) => {
      if (valores.length !== destino.length) {
        throw new ErrorSql(`Hay ${contar(valores.length, 'valor', 'valores')} para ${contar(destino.length, 'columna', 'columnas')}.`, tramo);
      }
      const fila: Valor[] = tabla.columnas.map(() => null);
      valores.forEach((e, i) => { fila[destino[i]!] = compilar(e, { tablas: [] }).evaluar([]); });
      tabla.columnas.forEach((c, i) => validar(c, fila[i]!, valores[destino.indexOf(i)]?.tramo ?? tramo));
      return fila;
    });
    this.insertar(tabla, nuevas, filas.map((f) => f.tramo));
    return cambio(nuevas.length, 'añadida', null);
  }

  /** Primero se comprueba todo y después se escribe, para que un fallo no deje medio INSERT hecho. */
  private insertar(tabla: Tabla, filas: Iterable<Fila>, tramos: readonly Tramo[] = []): void {
    const lista = [...filas];
    const { clavePrimaria } = tabla;
    const claves = new Set<Valor>();
    lista.forEach((fila, i) => {
      tabla.columnas.forEach((columna, c) => validar(columna, fila[c] ?? null, tramos[i] ?? null));
      tabla.comprobarTamano(fila);
      if (clavePrimaria === null) return;
      const clave = fila[clavePrimaria]!;
      if (claves.has(clave) || tabla.buscarClave(clave) !== undefined) throw claveRepetida(tabla, clave, tramos[i] ?? null);
      claves.add(clave);
    });
    for (const fila of lista) tabla.insertar(fila);
  }

  private update(s: Update, opciones: OpcionesPlan): Resultado {
    const { tabla, acceso, plan, ambito } = this.planificarCambio(s, opciones);
    const posiciones = posicionesUnicas(tabla, s.cambios.map((c) => c.columna));
    const cambios = s.cambios.map(({ valor }, i) => {
      const { tipo, evaluar } = compilar(valor, ambito);
      const columna = tabla.columnas[posiciones[i]!]!;
      if (tipo !== null && !admite(columna.tipo, tipo)) throw tipoEquivocado(columna, tipo, valor.tramo);
      return { columna, posicion: posiciones[i]!, evaluar, tramo: valor.tramo };
    });

    // Se reúnen todas las filas antes de tocar ninguna: si una cambia de sitio
    // mientras se recorre la tabla, podría volver a aparecer y cambiar dos veces.
    const afectadas = [...acceder(acceso)].map(({ rid, tupla }) => {
      const vieja = tupla[0]!;
      const nueva = vieja.slice();
      for (const { columna, posicion, evaluar, tramo } of cambios) {
        const valor = evaluar(tupla);
        validar(columna, valor, tramo);
        nueva[posicion] = valor;
      }
      tabla.comprobarTamano(nueva);
      return { rid, vieja, nueva };
    });
    if (tabla.clavePrimaria !== null && posiciones.includes(tabla.clavePrimaria)) comprobarClaves(tabla, tabla.clavePrimaria, afectadas);

    for (const { rid, vieja, nueva } of afectadas) tabla.reemplazar(rid, vieja, nueva);
    acceso.medida.filas = plan.medida.filas = afectadas.length;
    return cambio(afectadas.length, 'modificada', plan);
  }

  private delete(s: Delete, opciones: OpcionesPlan): Resultado {
    const { tabla, acceso, plan } = this.planificarCambio(s, opciones);
    const afectadas = [...acceder(acceso)];
    for (const { rid, tupla } of afectadas) tabla.borrar(rid, tupla[0]!);
    acceso.medida.filas = plan.medida.filas = afectadas.length;
    return cambio(afectadas.length, 'borrada', plan);
  }

  private planificarCambio(s: Update | Delete, opciones: OpcionesPlan): CambioPlanificado {
    const tabla = buscarTabla(this.tablas, s.tabla.texto, s.tabla.tramo);
    const ambito: Ambito = { tablas: [{ alias: tabla.nombre, tabla }] };
    if (s.donde) compilarCondicion(s.donde, ambito);
    const acceso = planificarAcceso(ambito, s.donde ? [s.donde] : [], opciones);
    const plan: NodoModificar = {
      tipo: 'modificar', titulo: s.clase === 'update' ? `Modificar ${tabla.nombre}` : `Borrar de ${tabla.nombre}`,
      detalles: s.clase === 'update' ? [s.cambios.map((c) => `${c.columna.texto} = ${escribir(c.valor)}`).join(', ')] : [],
      filasEstimadas: acceso.filasEstimadas, coste: acceso.coste + acceso.filasEstimadas * COSTE_FILA,
      hijos: [acceso], medida: new Medida(),
    };
    return { tabla, ambito, acceso, plan };
  }

  // ---------- Esquema ----------

  private createTable({ tabla: { texto, tramo }, columnas }: CreateTable): Resultado {
    if (this.tablas.has(texto)) throw new ErrorSql(`Ya existe una tabla llamada «${texto}».`, tramo);
    const nombres = new Set<string>();
    for (const { nombre } of columnas) {
      if (nombres.has(nombre.texto)) throw new ErrorSql(`La columna «${nombre.texto}» está repetida.`, nombre.tramo);
      nombres.add(nombre.texto);
    }
    const claves = columnas.filter((c) => c.clavePrimaria);
    if (claves.length > 1) throw new ErrorSql('La clave primaria solo puede ser de una columna.', claves[1]!.nombre.tramo);
    if (claves.length === 1) this.exigirIndiceLibre(`${texto}_pk`, tramo);
    this.tablas.set(texto, new Tabla(
      texto,
      columnas.map(({ nombre, tipo, obligatoria }) => ({ nombre: nombre.texto, tipo, obligatoria })),
      claves.length ? columnas.indexOf(claves[0]!) : null,
    ));
    return esquema(`Tabla ${texto} creada`);
  }

  private createIndex({ indice, tabla: nombre, columna }: CreateIndex): Resultado {
    const tabla = buscarTabla(this.tablas, nombre.texto, nombre.tramo);
    const posicion = tabla.posicion(columna.texto, columna.tramo);
    this.exigirIndiceLibre(indice.texto, indice.tramo);
    const { arbol } = tabla.crearIndice(indice.texto, posicion);
    return esquema(`Índice ${indice.texto} creado con ${contar(arbol.entradas, 'entrada', 'entradas')}`);
  }

  private dropIndex({ texto, tramo }: Nombre): Resultado {
    for (const tabla of this.tablas.values()) {
      const indice = tabla.indices.get(texto);
      if (!indice) continue;
      if (indice.primario) throw new ErrorSql(`${texto} es el índice de la clave primaria de ${tabla.nombre} y no se puede quitar.`, tramo);
      tabla.quitarIndice(texto);
      return esquema(`Índice ${texto} borrado`);
    }
    const nombres = [...this.tablas.values()].flatMap((t) => [...t.indices.keys()]);
    throw new ErrorSql(`No existe el índice «${texto}».${sugerencia(texto, nombres)}`, tramo);
  }

  private exigirIndiceLibre(nombre: string, tramo: Tramo): void {
    for (const { indices } of this.tablas.values()) {
      if (indices.has(nombre)) throw new ErrorSql(`Ya existe un índice llamado «${nombre}».`, tramo);
    }
  }
}

interface CambioPlanificado {
  tabla: Tabla;
  ambito: Ambito;
  acceso: NodoAcceso;
  plan: NodoModificar;
}

// ---------- Comprobaciones ----------

const admite = (columna: Tipo, valor: Tipo): boolean => columna === valor || (columna === 'REAL' && valor === 'INTEGER') || (columna === 'INTEGER' && valor === 'REAL');

/** Un REAL entra en una columna INTEGER solo si no tiene decimales. */
function validar(columna: ColumnaTabla, valor: Valor, tramo: Tramo | null): void {
  if (valor === null) {
    if (columna.obligatoria) throw new ErrorSql(`La columna ${columna.nombre} no admite NULL.`, tramo);
    return;
  }
  const esperado = columna.tipo === 'TEXT' ? 'string' : columna.tipo === 'BOOLEAN' ? 'boolean' : 'number';
  if (typeof valor !== esperado || (columna.tipo === 'INTEGER' && !Number.isSafeInteger(valor))) {
    throw new ErrorSql(`La columna ${columna.nombre} es de tipo ${columna.tipo} y no admite ${literal(valor)}.`, tramo);
  }
}

function tipoEquivocado(columna: ColumnaTabla, tipo: Tipo, tramo: Tramo): ErrorSql {
  return new ErrorSql(`La columna ${columna.nombre} es de tipo ${columna.tipo} y no admite un valor ${tipo}.`, tramo);
}

function claveRepetida(tabla: Tabla, clave: Valor, tramo: Tramo | null): ErrorSql {
  return new ErrorSql(`Ya hay una fila en ${tabla.nombre} con la clave primaria ${literal(clave)}.`, tramo);
}

/** Dos filas pueden intercambiarse la clave: solo cuenta cómo queda la tabla al final. */
function comprobarClaves(tabla: Tabla, columna: number, afectadas: readonly { rid: Rid; nueva: Fila }[]): void {
  const cambiadas = new Set(afectadas.map((a) => a.rid));
  const claves = new Set<Valor>();
  for (const { nueva } of afectadas) {
    const clave = nueva[columna]!;
    const titular = tabla.buscarClave(clave);
    if (claves.has(clave) || (titular !== undefined && !cambiadas.has(titular))) throw claveRepetida(tabla, clave, null);
    claves.add(clave);
  }
}

function posicionesUnicas(tabla: Tabla, columnas: readonly Nombre[]): number[] {
  const posiciones = columnas.map((c) => tabla.posicion(c.texto, c.tramo));
  posiciones.forEach((p, i) => {
    if (posiciones.indexOf(p) !== i) throw new ErrorSql(`La columna «${columnas[i]!.texto}» está repetida.`, columnas[i]!.tramo);
  });
  return posiciones;
}

// ---------- Resultados ----------

function sumarPaginas(plan: Nodo): Resultado['paginas'] {
  let indice = 0;
  let tabla = 0;
  for (const { medida } of recorrerPlan(plan)) {
    indice += medida.paginasIndice;
    tabla += medida.paginasTabla;
  }
  return { indice, tabla, total: indice + tabla };
}

function esquema(mensaje: string): Resultado {
  return { clase: 'esquema', columnas: [], filas: [], mensaje, plan: null, paginas: { indice: 0, tabla: 0, total: 0 } };
}

function cambio(filas: number, participio: string, plan: Nodo | null): Resultado {
  return {
    clase: 'cambio', columnas: [], filas: [], mensaje: contar(filas, `fila ${participio}`, `filas ${participio}s`), plan,
    paginas: plan ? sumarPaginas(plan) : { indice: 0, tabla: 0, total: 0 },
  };
}

const numero = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });

function contar(n: number, uno: string, varios: string): string {
  return `${numero.format(n)} ${n === 1 ? uno : varios}`;
}

