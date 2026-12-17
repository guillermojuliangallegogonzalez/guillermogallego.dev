import { Medida } from './almacen';
import type { Agregado, Expresion, Select } from './ast';
import { COSTE_FILA } from './costes';
import { ErrorSql, sugerencia, type Tramo } from './errores';
import { agregadosDe, compilar, compilarCondicion, huella, resolver, type Ambito } from './expresiones';
import type { Nodo } from './plan';
import { planificarUniones, type OpcionesPlan } from './planificador';
import type { Tabla } from './tabla';
import { escribir } from './texto';
import type { Tipo } from './valores';

export interface ConsultaPlanificada {
  columnas: string[];
  plan: Nodo;
}

interface Salida {
  expresion: Expresion;
  nombre: string;
  alias: string | null;
}

export function buscarTabla(tablas: ReadonlyMap<string, Tabla>, nombre: string, tramo: Tramo): Tabla {
  const tabla = tablas.get(nombre);
  if (!tabla) throw new ErrorSql(`No existe la tabla «${nombre}».${sugerencia(nombre, tablas.keys())}`, tramo);
  return tabla;
}

/**
 * Plan completo de un SELECT. Sobre la lectura y las uniones se apilan, en el
 * orden que marca SQL: agrupar, HAVING, ordenar, proyectar, DISTINCT y LIMIT.
 */
export function planificarSelect(select: Select, tablas: ReadonlyMap<string, Tabla>, opciones: OpcionesPlan): ConsultaPlanificada {
  const ambito = ambitoDe(select, tablas);
  const salidas = salidasDe(select, ambito);
  // Cada ON solo puede citar las tablas escritas hasta ese punto.
  select.uniones.forEach((on, i) => compilarCondicion(on, { tablas: ambito.tablas.slice(0, i + 2) }));
  if (select.donde) compilarCondicion(select.donde, ambito);

  let plan = planificarUniones(ambito, [...select.uniones, ...(select.donde ? [select.donde] : [])], opciones);

  const grupos = select.grupos.map((e) => sustituirAlias(e, salidas, ambito, false));
  const orden = select.orden.map((o) => ({ ...o, expresion: sustituirAlias(o.expresion, salidas, ambito, true) }));
  const posteriores = [...salidas.map((s) => s.expresion), ...(select.teniendo ? [select.teniendo] : []), ...orden.map((o) => o.expresion)];
  const agregados = posteriores.flatMap(agregadosDe);

  let ambitoFinal = ambito;
  if (grupos.length > 0 || agregados.length > 0 || select.teniendo) {
    const agrupado = agrupar(plan, grupos, agregados, ambito);
    plan = agrupado.plan;
    ambitoFinal = agrupado.ambito;
  }
  if (select.teniendo) {
    const filasEstimadas = plan.filasEstimadas / 3;
    plan = {
      tipo: 'filtro', titulo: 'Filtrar los grupos', detalles: [`Se queda con ${escribir(select.teniendo)}`],
      filtro: compilarCondicion(select.teniendo, ambitoFinal), ...encima(plan, filasEstimadas),
    };
  }
  if (orden.length > 0) {
    if (select.distintos) exigirOrdenVisible(orden, salidas, ambito);
    plan = {
      tipo: 'ordenar', titulo: 'Ordenar', detalles: [orden.map((o) => escribir(o.expresion) + (o.descendente ? ' DESC' : '')).join(', ')],
      criterios: orden.map((o) => ({ evaluar: compilar(o.expresion, ambitoFinal).evaluar, descendente: o.descendente })),
      ...encima(plan, plan.filasEstimadas),
    };
  }
  plan = {
    tipo: 'proyectar', titulo: 'Elegir columnas', detalles: [salidas.map((s) => s.nombre).join(', ')],
    columnas: salidas.map((s) => compilar(s.expresion, ambitoFinal).evaluar), ...encima(plan, plan.filasEstimadas),
  };
  if (select.distintos) {
    plan = { tipo: 'distintos', titulo: 'Quitar repetidas', detalles: [], ...encima(plan, plan.filasEstimadas) };
  }
  if (select.limite !== null || select.salto > 0) {
    const { limite, salto } = select;
    const filas = Math.max(0, Math.min(plan.filasEstimadas - salto, limite ?? Infinity));
    const detalles = [limite === null ? '' : `${limite} como mucho`, salto ? `saltando ${salto}` : ''].filter(Boolean);
    plan = { tipo: 'limitar', titulo: 'Limitar filas', detalles: [detalles.join(', ')], limite, salto, ...encima(plan, filas) };
  }
  return { columnas: salidas.map((s) => s.nombre), plan };
}

/** Campos comunes de un operador que procesa en memoria todas las filas de su hijo. */
function encima(hijo: Nodo, filasEstimadas: number): Pick<Nodo, 'hijos' | 'filasEstimadas' | 'coste' | 'medida'> {
  return { hijos: [hijo], filasEstimadas, coste: hijo.coste + hijo.filasEstimadas * COSTE_FILA, medida: new Medida() };
}

function ambitoDe(select: Select, tablas: ReadonlyMap<string, Tabla>): Ambito {
  const vistos = new Set<string>();
  return {
    tablas: select.tablas.map(({ nombre, alias }) => {
      if (vistos.has(alias)) throw new ErrorSql(`El nombre «${alias}» está repetido: ponle un alias distinto.`, nombre.tramo);
      vistos.add(alias);
      return { alias, tabla: buscarTabla(tablas, nombre.texto, nombre.tramo) };
    }),
  };
}

/** Desarrolla los asteriscos y decide el título de cada columna. */
function salidasDe(select: Select, ambito: Ambito): Salida[] {
  return select.seleccion.flatMap((elemento): Salida[] => {
    if (elemento.clase === 'expresion') {
      const { expresion, alias } = elemento;
      const nombre = alias ?? (expresion.clase === 'columna' ? expresion.nombre : escribir(expresion));
      return [{ expresion, nombre, alias }];
    }
    const { tabla: pedida, tramo } = elemento;
    const elegidas = ambito.tablas.filter((t) => pedida === null || t.alias === pedida.texto);
    if (elegidas.length === 0) {
      throw new ErrorSql(`En esta consulta no hay ninguna tabla llamada «${pedida!.texto}».`, pedida!.tramo);
    }
    return elegidas.flatMap(({ alias, tabla }) => tabla.columnas.map(({ nombre }) => ({
      expresion: { clase: 'columna' as const, tabla: alias, nombre, tramo }, nombre, alias: null,
    })));
  });
}

/**
 * GROUP BY y ORDER BY admiten el número o el alias de una columna del SELECT. Si
 * un alias se llama como una columna real, ORDER BY prefiere el alias y
 * GROUP BY la columna, como PostgreSQL.
 */
function sustituirAlias(e: Expresion, salidas: readonly Salida[], ambito: Ambito, prefiereAlias: boolean): Expresion {
  if (e.clase === 'literal' && typeof e.valor === 'number') {
    const salida = salidas[e.valor - 1];
    if (!salida) throw new ErrorSql(`El SELECT tiene ${salidas.length} columnas: no hay ninguna con el número ${e.valor}.`, e.tramo);
    return salida.expresion;
  }
  if (e.clase !== 'columna' || e.tabla !== null) return e;
  const salida = salidas.find((s) => s.alias === e.nombre);
  if (!salida) return e;
  const existe = ambito.tablas.some(({ tabla }) => tabla.columnas.some((c) => c.nombre === e.nombre));
  return prefiereAlias || !existe ? salida.expresion : e;
}

function agrupar(hijo: Nodo, grupos: readonly Expresion[], agregados: readonly Agregado[], ambito: Ambito): { plan: Nodo; ambito: Ambito } {
  const calculadas = new Map<string, { posicion: number; tipo: Tipo | null }>();
  const claves = grupos.map((e, posicion) => {
    const { tipo, evaluar } = compilar(e, ambito);
    calculadas.set(huella(e, ambito), { posicion, tipo });
    return evaluar;
  });
  const calculos = agregados.flatMap((agregado) => {
    const clave = huella(agregado, ambito);
    if (calculadas.has(clave)) return [];
    const argumento = agregado.argumento ? compilar(agregado.argumento, ambito) : null;
    calculadas.set(clave, { posicion: calculadas.size, tipo: tipoAgregado(agregado, argumento?.tipo ?? null) });
    return [{ funcion: agregado.funcion, distintos: agregado.distintos, argumento: argumento?.evaluar ?? null }];
  });
  const plan: Nodo = {
    tipo: 'agrupar', titulo: grupos.length ? 'Agrupar' : 'Resumir en una fila',
    detalles: [
      ...(grupos.length ? [`Un grupo por ${grupos.map((g) => escribir(g)).join(', ')}`] : []),
      ...(calculos.length ? [[...new Set(agregados.map((a) => escribir(a)))].join(', ')] : []),
    ],
    claves, agregados: calculos, ...encima(hijo, gruposEstimados(grupos, hijo.filasEstimadas, ambito)),
  };
  return { plan, ambito: { tablas: ambito.tablas, calculadas } };
}

function gruposEstimados(grupos: readonly Expresion[], filas: number, ambito: Ambito): number {
  let combinaciones = 1;
  for (const e of grupos) {
    if (e.clase !== 'columna') {
      combinaciones *= 10;
      continue;
    }
    const { tabla, columna } = resolver(e, ambito);
    combinaciones *= Math.max(1, ambito.tablas[tabla]!.tabla.estadisticas().columnas[columna]!.distintos);
  }
  return grupos.length ? Math.min(filas, combinaciones) : 1;
}

function tipoAgregado({ funcion, argumento, tramo }: Agregado, tipo: Tipo | null): Tipo | null {
  if (funcion === 'COUNT') return 'INTEGER';
  if ((funcion === 'SUM' || funcion === 'AVG') && (tipo === 'TEXT' || tipo === 'BOOLEAN')) {
    throw new ErrorSql(`${funcion} necesita números, pero «${escribir(argumento!)}» es de tipo ${tipo}.`, tramo);
  }
  return funcion === 'AVG' ? 'REAL' : tipo;
}

function exigirOrdenVisible(orden: Select['orden'], salidas: readonly Salida[], ambito: Ambito): void {
  const visibles = new Set(salidas.map((s) => huella(s.expresion, ambito)));
  for (const { expresion } of orden) {
    if (!visibles.has(huella(expresion, ambito))) {
      throw new ErrorSql('Con DISTINCT solo se puede ordenar por columnas que estén en el SELECT.', expresion.tramo);
    }
  }
}
