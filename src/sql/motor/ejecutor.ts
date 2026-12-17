import { direccion, paginaDe, ranuraDe } from './almacen';
import type { Rid } from './arbol-b';
import { ErrorSql } from './errores';
import type { Evaluador, Tupla } from './expresiones';
import type { Condicion, Nodo, NodoAcceso, NodoAgrupar, NodoBucle, NodoBucleIndice, NodoHash, NodoIndice, NodoOrdenar } from './plan';
import { claveDe, comparar, compararConNulos, type Fila, type Valor } from './valores';

type Filas = Generator<Tupla, void, undefined>;

/** Corta las consultas que combinan demasiadas filas: aquí comparten hilo con la página. */
export class Freno {
  private pasos = 0;

  constructor(private readonly maximo = Infinity) {}

  paso(): void {
    if (++this.pasos > this.maximo) {
      throw new ErrorSql('Esta consulta combina demasiadas filas y la he parado. Añade una igualdad en el ON o más condiciones en el WHERE.');
    }
  }
}

/**
 * Cada operador pide filas a sus hijos de una en una. Si un LIMIT deja de pedir,
 * los de abajo se paran y no leen más páginas.
 */
export function* ejecutar(nodo: Nodo, freno = new Freno()): Filas {
  for (const tupla of operar(nodo, freno)) {
    freno.paso();
    nodo.medida.filas++;
    yield tupla;
  }
}

function operar(nodo: Nodo, freno: Freno): Filas {
  switch (nodo.tipo) {
    case 'tabla': case 'indice': return soloTuplas(nodo);
    case 'bucleIndice': return bucleConIndice(nodo, freno);
    case 'hash': return unirConHash(nodo, freno);
    case 'bucle': return unirTodas(nodo, freno);
    case 'agrupar': return agrupar(nodo, freno);
    case 'filtro': return filtrar(nodo.hijos[0]!, nodo.filtro, freno);
    case 'ordenar': return ordenar(nodo, freno);
    case 'proyectar': return proyectar(nodo.hijos[0]!, nodo.columnas, freno);
    case 'distintos': return quitarRepetidas(nodo.hijos[0]!, freno);
    case 'limitar': return limitar(nodo.hijos[0]!, nodo.limite ?? Infinity, nodo.salto, freno);
    case 'modificar': throw new Error('Los cambios de datos los aplica BaseDatos.');
  }
}

// ---------- Lectura ----------

export interface Encontrada {
  rid: Rid;
  tupla: Tupla;
}

/** Filas de una tabla que cumplen el filtro del nodo, con su dirección. */
export function* acceder(nodo: NodoAcceso): Generator<Encontrada, void, undefined> {
  if (nodo.tipo === 'tabla') {
    const { almacen } = nodo.tabla;
    for (let pagina = 0; pagina < almacen.totalPaginas; pagina++) {
      const filas = almacen.leerPagina(pagina, nodo.medida);
      for (let ranura = 0; ranura < filas.length; ranura++) {
        const fila = filas[ranura];
        if (fila) yield* admitir(nodo, direccion(pagina, ranura), fila, []);
      }
    }
    return;
  }
  if (nodo.busqueda.clase === 'sonda') throw new Error('Una sonda necesita la fila externa.');
  const rids: Rid[] = [];
  for (const rango of nodo.busqueda.rangos) {
    nodo.medida.empezarBusqueda(rango);
    for (const rid of nodo.indice.arbol.recorrer(rango, (n, i) => nodo.medida.leerNodo(n, i))) rids.push(rid);
  }
  yield* traer(nodo, rids, []);
}

/**
 * Del índice salen direcciones. Ordenarlas por página antes de ir a la tabla
 * evita volver dos veces a la misma, a cambio de perder el orden del índice.
 */
function* traer(nodo: NodoIndice, rids: Rid[], externa: Tupla): Generator<Encontrada, void, undefined> {
  rids.sort((a, b) => a - b);
  let abierta = -1;
  let filas: readonly (Fila | null)[] = [];
  for (const rid of rids) {
    if (paginaDe(rid) !== abierta) {
      abierta = paginaDe(rid);
      filas = nodo.tabla.almacen.leerPagina(abierta, nodo.medida);
    }
    yield* admitir(nodo, rid, filas[ranuraDe(rid)]!, externa);
  }
}

function* admitir(nodo: NodoAcceso, rid: Rid, fila: Fila, externa: Tupla): Generator<Encontrada, void, undefined> {
  nodo.medida.examinadas++;
  const tupla = externa.slice();
  tupla[nodo.posicion] = fila;
  if (cumple(nodo.filtro, tupla)) yield { rid, tupla };
}

function* soloTuplas(nodo: NodoAcceso): Filas {
  for (const { tupla } of acceder(nodo)) yield tupla;
}

/** NULL no basta: solo pasa lo que es verdadero. */
function cumple(filtro: Condicion | null, tupla: Tupla): boolean {
  return filtro === null || filtro(tupla) === true;
}

// ---------- Uniones ----------

function* bucleConIndice(nodo: NodoBucleIndice, freno: Freno): Filas {
  const [externo, interno] = nodo.hijos as [Nodo, NodoIndice];
  if (interno.busqueda.clase !== 'sonda') throw new Error('El lado interno tiene que ser una sonda.');
  const { clave } = interno.busqueda;
  for (const externa of ejecutar(externo, freno)) {
    const valor = clave(externa);
    if (valor === null) continue;
    const limite = { valor, incluido: true };
    const rango = { desde: limite, hasta: limite };
    interno.medida.empezarBusqueda(rango);
    const rids = [...interno.indice.arbol.recorrer(rango, (n, i) => interno.medida.leerNodo(n, i))];
    for (const { tupla } of traer(interno, rids, externa)) {
      interno.medida.filas++;
      freno.paso();
      if (cumple(nodo.filtro, tupla)) yield tupla;
    }
  }
}

function* unirConHash(nodo: NodoHash, freno: Freno): Filas {
  const [sonda, construccion] = nodo.hijos as [Nodo, Nodo];
  const tabla = new Map<Valor, Tupla[]>();
  for (const tupla of ejecutar(construccion, freno)) {
    const clave = claveUnion(nodo.clavesTabla, tupla);
    if (clave === null) continue;
    const iguales = tabla.get(clave);
    if (iguales) iguales.push(tupla);
    else tabla.set(clave, [tupla]);
  }
  if (tabla.size === 0) return;
  for (const tupla of ejecutar(sonda, freno)) {
    const clave = claveUnion(nodo.clavesSonda, tupla);
    if (clave === null) continue;
    for (const otra of tabla.get(clave) ?? []) {
      freno.paso();
      const unida = combinar(tupla, otra);
      if (cumple(nodo.filtro, unida)) yield unida;
    }
  }
}

/** null si alguna parte es NULL: en una unión, NULL no es igual ni a otro NULL. */
function claveUnion(claves: readonly Evaluador[], tupla: Tupla): Valor {
  if (claves.length === 1) return claves[0]!(tupla);
  const valores = claves.map((clave) => clave(tupla));
  return valores.includes(null) ? null : claveDe(valores);
}

function* unirTodas(nodo: NodoBucle, freno: Freno): Filas {
  const [externo, interno] = nodo.hijos as [Nodo, Nodo];
  const internas = [...ejecutar(interno, freno)];
  if (internas.length === 0) return;
  for (const externa of ejecutar(externo, freno)) {
    for (const interna of internas) {
      freno.paso();
      const unida = combinar(externa, interna);
      if (cumple(nodo.filtro, unida)) yield unida;
    }
  }
}

function combinar(a: Tupla, b: Tupla): Tupla {
  const unida = a.slice();
  for (let i = 0; i < b.length; i++) if (b[i]) unida[i] = b[i];
  return unida;
}

// ---------- Operadores en memoria ----------

function* filtrar(hijo: Nodo, filtro: Condicion, freno: Freno): Filas {
  for (const tupla of ejecutar(hijo, freno)) if (cumple(filtro, tupla)) yield tupla;
}

function* proyectar(hijo: Nodo, columnas: readonly Evaluador[], freno: Freno): Filas {
  for (const tupla of ejecutar(hijo, freno)) yield [columnas.map((columna) => columna(tupla))];
}

function* quitarRepetidas(hijo: Nodo, freno: Freno): Filas {
  const vistas = new Set<string>();
  for (const tupla of ejecutar(hijo, freno)) {
    const clave = claveDe(tupla[0]!);
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    yield tupla;
  }
}

function* limitar(hijo: Nodo, limite: number, salto: number, freno: Freno): Filas {
  if (limite === 0) return;
  let vistas = 0;
  for (const tupla of ejecutar(hijo, freno)) {
    if (++vistas > salto) yield tupla;
    if (vistas >= salto + limite) return;
  }
}

function* ordenar(nodo: NodoOrdenar, freno: Freno): Filas {
  const { criterios } = nodo;
  const filas = [...ejecutar(nodo.hijos[0]!, freno)].map((tupla) => ({ tupla, claves: criterios.map((c) => c.evaluar(tupla)) }));
  filas.sort((a, b) => {
    for (let i = 0; i < criterios.length; i++) {
      const orden = compararConNulos(a.claves[i]!, b.claves[i]!);
      if (orden !== 0) return criterios[i]!.descendente ? -orden : orden;
    }
    return 0;
  });
  for (const { tupla } of filas) yield tupla;
}

function* agrupar(nodo: NodoAgrupar, freno: Freno): Filas {
  const grupos = new Map<string, { claves: Valor[]; acumuladores: Acumulador[] }>();
  const nuevo = (claves: Valor[]) => ({ claves, acumuladores: nodo.agregados.map((a) => new Acumulador(a.funcion, a.distintos)) });
  // Sin GROUP BY hay siempre un grupo, aunque no llegue ninguna fila: COUNT(*) da 0.
  if (nodo.claves.length === 0) grupos.set(claveDe([]), nuevo([]));

  for (const tupla of ejecutar(nodo.hijos[0]!, freno)) {
    const claves = nodo.claves.map((clave) => clave(tupla));
    const huella = claveDe(claves);
    let grupo = grupos.get(huella);
    if (!grupo) grupos.set(huella, (grupo = nuevo(claves)));
    nodo.agregados.forEach(({ argumento }, i) => grupo.acumuladores[i]!.anotar(argumento ? argumento(tupla) : true));
  }
  for (const { claves, acumuladores } of grupos.values()) yield [[...claves, ...acumuladores.map((a) => a.resultado())]];
}

/** Los agregados se saltan los NULL; COUNT(*) llega aquí como un TRUE por fila. */
class Acumulador {
  private cuenta = 0;
  private suma = 0;
  private extremo: Valor = null;
  private readonly vistos: Set<Valor> | null;

  constructor(private readonly funcion: NodoAgrupar['agregados'][number]['funcion'], distintos: boolean) {
    this.vistos = distintos ? new Set() : null;
  }

  anotar(valor: Valor): void {
    if (valor === null || this.vistos?.has(valor)) return;
    this.vistos?.add(valor);
    this.cuenta++;
    if (this.funcion === 'SUM' || this.funcion === 'AVG') this.suma += valor as number;
    else if (this.funcion === 'MIN' || this.funcion === 'MAX') {
      const orden = this.extremo === null ? 0 : comparar(valor, this.extremo);
      if (this.extremo === null || (this.funcion === 'MIN' ? orden < 0 : orden > 0)) this.extremo = valor;
    }
  }

  resultado(): Valor {
    switch (this.funcion) {
      case 'COUNT': return this.cuenta;
      case 'SUM': return this.cuenta ? this.suma : null;
      case 'AVG': return this.cuenta ? this.suma / this.cuenta : null;
      default: return this.extremo;
    }
  }
}
