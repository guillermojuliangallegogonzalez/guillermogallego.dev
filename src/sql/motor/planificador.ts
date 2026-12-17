import { acotar, cruzar, type Acotacion } from './acotacion';
import { Medida } from './almacen';
import type { Expresion } from './ast';
import type { Rango } from './arbol-b';
import { COSTE_FILA, costeIndice, costeTabla, fraccionAcotacion } from './costes';
import { ErrorSql } from './errores';
import { fraccionIgual } from './estadisticas';
import { compilar, compilarCondicion, resolver, tablasDe, type Ambito } from './expresiones';
import type { Condicion, Nodo, NodoAcceso, NodoIndice } from './plan';
import type { Indice } from './tabla';
import { escribir } from './texto';
import { literal } from './valores';

export interface OpcionesPlan {
  /** Índices que hay que tratar como si no existieran. */
  ignorar?: ReadonlySet<string>;
  /** Índice que se usa siempre que se pueda, aunque salga más caro. */
  forzar?: string;
}

const MAXIMO_TABLAS = 8;
/** Selectividad de las condiciones sobre las que no hay ningún dato. */
const FRACCION_DESCONOCIDA = 1 / 3;

/** Una condición unida al resto con AND, con las tablas que necesita como máscara de bits. */
interface Conjuncion {
  expresion: Expresion;
  mascara: number;
}

/** Manera de obtener un conjunto de tablas unidas. El nodo solo se construye si gana. */
interface Candidato {
  coste: number;
  filas: number;
  construir: () => Nodo;
}

interface CandidatoAcceso extends Candidato {
  indice: Indice | null;
  construir: () => NodoAcceso;
}

/** Elige cómo leer y unir las tablas para que se cumplan todas las condiciones. */
export function planificarUniones(ambito: Ambito, condiciones: readonly Expresion[], opciones: OpcionesPlan): Nodo {
  return new Planificador(ambito, condiciones, opciones).mejorUnion();
}

/** Igual, para una sola tabla: UPDATE y DELETE necesitan saber de dónde sale cada fila. */
export function planificarAcceso(ambito: Ambito, condiciones: readonly Expresion[], opciones: OpcionesPlan): NodoAcceso {
  return new Planificador(ambito, condiciones, opciones).mejorAcceso(0).construir();
}

class Planificador {
  private readonly condiciones: Conjuncion[];

  constructor(
    private readonly ambito: Ambito,
    condiciones: readonly Expresion[],
    private readonly opciones: OpcionesPlan,
  ) {
    if (ambito.tablas.length > MAXIMO_TABLAS) {
      throw new ErrorSql(`Se pueden unir ${MAXIMO_TABLAS} tablas como máximo.`);
    }
    this.condiciones = condiciones.flatMap(separarAnd).map((expresion) => {
      let mascara = 0;
      for (const t of tablasDe(expresion, ambito)) mascara |= 1 << t;
      // Una condición sin columnas se comprueba al leer la primera tabla.
      return { expresion, mascara: mascara || 1 };
    });
  }

  // ---------- Orden de las uniones ----------

  /**
   * Programación dinámica: la mejor forma de unir un conjunto de tablas sale de
   * la mejor forma de unir ese conjunto sin una de ellas. `mejores[m]` guarda la
   * ganadora para las tablas cuyos bits están en m.
   */
  mejorUnion(): Nodo {
    const n = this.ambito.tablas.length;
    const mejores: (Candidato | undefined)[] = [];
    for (let mascara = 1; mascara < 1 << n; mascara++) {
      let mejor: Candidato | undefined;
      for (let t = 0; t < n; t++) {
        if (!(mascara & (1 << t))) continue;
        const resto = mascara ^ (1 << t);
        const opciones = resto === 0 ? [this.mejorAcceso(t)] : this.unir(mejores[resto]!, resto, t);
        for (const opcion of opciones) if (!mejor || opcion.coste < mejor.coste) mejor = opcion;
      }
      mejores[mascara] = mejor;
    }
    return mejores[(1 << n) - 1]!.construir();
  }

  /** Formas de añadir la tabla t a un conjunto ya unido. */
  private unir(izquierda: Candidato, mascara: number, t: number): Candidato[] {
    const bit = 1 << t;
    const aplicables = this.condiciones.filter((c) => c.mascara & bit && c.mascara & mascara && !(c.mascara & ~(mascara | bit)));
    const igualdades = aplicables.flatMap((c) => this.comoIgualdad(c, bit));
    const derecha = this.mejorAcceso(t);
    const fraccion = aplicables.reduce((f, c) => f * this.fraccion(c.expresion), 1);
    const filas = izquierda.filas * derecha.filas * fraccion;
    const costeSalida = filas * COSTE_FILA;

    const candidatos: Candidato[] = igualdades.flatMap((igualdad) => {
      const candidato = this.bucleConIndice(izquierda, t, igualdad, aplicables, filas);
      return candidato ? [candidato] : [];
    });
    if (igualdades.length > 0) {
      const propias = new Set(igualdades.map((i) => i.condicion));
      const filtro = this.filtro(aplicables.filter((c) => !propias.has(c)));
      const construirConDerecha = derecha.filas <= izquierda.filas;
      const coste = izquierda.coste + derecha.coste + (izquierda.filas + derecha.filas) * COSTE_FILA + costeSalida;
      candidatos.push({
        coste, filas,
        construir: () => {
          const ladoIzquierdo = igualdades.map((i) => compilar(i.fuera, this.ambito).evaluar);
          const ladoDerecho = igualdades.map((i) => compilar(i.dentro, this.ambito).evaluar);
          const hijos = [izquierda.construir(), derecha.construir()];
          return {
            tipo: 'hash', titulo: 'Unir con tabla hash',
            detalles: [igualdades.map((i) => escribir(i.condicion.expresion)).join(' AND '), ...filtro.detalles],
            clavesSonda: construirConDerecha ? ladoIzquierdo : ladoDerecho,
            clavesTabla: construirConDerecha ? ladoDerecho : ladoIzquierdo,
            hijos: construirConDerecha ? hijos : hijos.reverse(),
            filtro: filtro.condicion, filasEstimadas: filas, coste, medida: new Medida(),
          };
        },
      });
    } else {
      const coste = izquierda.coste + derecha.coste + izquierda.filas * derecha.filas * COSTE_FILA + costeSalida;
      const filtro = this.filtro(aplicables);
      candidatos.push({
        coste, filas,
        construir: () => ({
          tipo: 'bucle', titulo: 'Unir comparando todas con todas', detalles: filtro.detalles, filtro: filtro.condicion,
          hijos: [izquierda.construir(), derecha.construir()], filasEstimadas: filas, coste, medida: new Medida(),
        }),
      });
    }
    return candidatos;
  }

  /** Por cada fila de la izquierda, una búsqueda en el índice de la tabla nueva. */
  private bucleConIndice(
    izquierda: Candidato, t: number, igualdad: Igualdad, aplicables: readonly Conjuncion[], filas: number,
  ): Candidato | null {
    if (igualdad.dentro.clase !== 'columna') return null;
    const { alias, tabla } = this.ambito.tablas[t]!;
    const { columna } = resolver(igualdad.dentro, this.ambito);
    const indice = this.indicesUtiles(t).find((i) => i.columna === columna);
    if (!indice) return null;

    const fraccion = fraccionIgual(tabla.estadisticas().columnas[columna]!);
    const costeBusquedas = izquierda.filas * costeIndice(tabla, indice, 1, fraccion);
    const coste = izquierda.coste + costeBusquedas + filas * COSTE_FILA;
    const propio = this.filtro(this.condicionesDe(t));
    const comun = this.filtro(aplicables.filter((c) => c !== igualdad.condicion));
    return {
      coste, filas,
      construir: () => {
        const interno: NodoIndice = {
          tipo: 'indice', titulo: `Buscar en el índice ${indice.nombre}`,
          detalles: [`${nombreTabla(tabla.nombre, alias)}: una búsqueda por fila con ${escribir(igualdad.condicion.expresion)}`, ...propio.detalles],
          tabla, posicion: t, indice, filtro: propio.condicion, alternativas: [],
          busqueda: { clase: 'sonda', clave: compilar(igualdad.fuera, this.ambito).evaluar },
          filasEstimadas: izquierda.filas * tabla.almacen.filas * fraccion * this.fraccionDe(t),
          coste: costeBusquedas, hijos: [], medida: new Medida(),
        };
        return {
          tipo: 'bucleIndice', titulo: 'Unir fila a fila con un índice', detalles: comun.detalles, filtro: comun.condicion,
          hijos: [izquierda.construir(), interno], filasEstimadas: filas, coste, medida: new Medida(),
        };
      },
    };
  }

  /** Reconoce «algo de las tablas ya unidas = algo de la tabla nueva». */
  private comoIgualdad(condicion: Conjuncion, bit: number): Igualdad[] {
    const e = condicion.expresion;
    if (e.clase !== 'comparacion' || e.operador !== '=') return [];
    const lado = (x: Expresion): 'dentro' | 'fuera' | 'mixto' => {
      const tablas = [...tablasDe(x, this.ambito)];
      const dentro = tablas.filter((t) => bit === 1 << t).length;
      if (tablas.length === 0 || (dentro > 0 && dentro < tablas.length)) return 'mixto';
      return dentro ? 'dentro' : 'fuera';
    };
    const [a, b] = [lado(e.izquierda), lado(e.derecha)];
    if (a === 'fuera' && b === 'dentro') return [{ condicion, fuera: e.izquierda, dentro: e.derecha }];
    if (a === 'dentro' && b === 'fuera') return [{ condicion, fuera: e.derecha, dentro: e.izquierda }];
    return [];
  }

  // ---------- Lectura de una tabla ----------

  mejorAcceso(t: number): CandidatoAcceso {
    const { alias, tabla } = this.ambito.tablas[t]!;
    const condiciones = this.condicionesDe(t);
    const filas = tabla.almacen.filas * this.fraccionDe(t);
    const nombre = nombreTabla(tabla.nombre, alias);
    const comun = { tabla, posicion: t, filasEstimadas: filas, hijos: [] };

    const coste = costeTabla(tabla);
    const completo = this.filtro(condiciones);
    const candidatos: CandidatoAcceso[] = [{
      indice: null, coste, filas,
      construir: () => ({
        ...comun, tipo: 'tabla', titulo: `Leer entera la tabla ${nombre}`, detalles: completo.detalles,
        filtro: completo.condicion, alternativas: [], coste, medida: new Medida(),
      }),
    }];

    const acotaciones = this.acotacionesDe(t);
    for (const indice of this.indicesUtiles(t)) {
      const acotada = acotaciones.get(indice.columna);
      if (!acotada) continue;
      const { acotacion } = acotada;
      const fraccion = fraccionAcotacion(tabla.estadisticas().columnas[indice.columna]!, acotacion);
      const busquedas = acotacion.clase === 'puntos' ? acotacion.valores.length : 1;
      const costePropio = costeIndice(tabla, indice, busquedas, fraccion);
      const resto = this.filtro(condiciones.filter((c) => !acotada.condiciones.includes(c)));
      candidatos.push({
        indice, coste: costePropio, filas,
        construir: () => ({
          ...comun, tipo: 'indice', titulo: `Buscar en el índice ${indice.nombre}`,
          detalles: [`${nombre}: ${describirAcotacion(tabla.columnas[indice.columna]!.nombre, acotacion)}`, ...resto.detalles],
          indice, busqueda: { clase: 'rangos', rangos: comoRangos(acotacion) },
          filtro: resto.condicion, alternativas: [], coste: costePropio, medida: new Medida(),
        }),
      });
    }

    const { forzar } = this.opciones;
    const elegido = candidatos.find((c) => c.indice !== null && c.indice.nombre === forzar)
      ?? candidatos.reduce((mejor, c) => (c.coste < mejor.coste ? c : mejor));
    const alternativas = candidatos
      .filter((c) => c !== elegido)
      .map((c) => ({ indice: c.indice?.nombre ?? null, coste: c.coste }));
    return { ...elegido, construir: () => ({ ...elegido.construir(), alternativas }) };
  }

  private indicesUtiles(t: number): Indice[] {
    return [...this.ambito.tablas[t]!.tabla.indices.values()].filter((i) => !this.opciones.ignorar?.has(i.nombre));
  }

  private condicionesDe(t: number): Conjuncion[] {
    return this.condiciones.filter((c) => c.mascara === 1 << t);
  }

  /** Junta por columna las condiciones que un índice puede resolver: fecha >= a AND fecha < b es un solo rango. */
  private acotacionesDe(t: number): Map<number, { acotacion: Acotacion; condiciones: Conjuncion[] }> {
    const porColumna = new Map<number, { acotacion: Acotacion; condiciones: Conjuncion[] }>();
    for (const condicion of this.condicionesDe(t)) {
      const nueva = acotar(condicion.expresion, this.ambito);
      if (!nueva) continue;
      const previa = porColumna.get(nueva.columna);
      porColumna.set(nueva.columna, {
        acotacion: previa ? cruzar(previa.acotacion, nueva.acotacion) : nueva.acotacion,
        condiciones: [...(previa?.condiciones ?? []), condicion],
      });
    }
    return porColumna;
  }

  // ---------- Estimaciones ----------

  /** Fracción de la tabla t que pasa sus propias condiciones, suponiéndolas independientes. */
  private fraccionDe(t: number): number {
    const { columnas } = this.ambito.tablas[t]!.tabla.estadisticas();
    const acotaciones = this.acotacionesDe(t);
    const resueltas = new Set([...acotaciones.values()].flatMap((a) => a.condiciones));
    let fraccion = 1;
    for (const [columna, { acotacion }] of acotaciones) fraccion *= fraccionAcotacion(columnas[columna]!, acotacion);
    for (const c of this.condicionesDe(t)) if (!resueltas.has(c)) fraccion *= this.fraccion(c.expresion);
    return fraccion;
  }

  private fraccion(e: Expresion): number {
    const estadistica = (x: Expresion) => {
      if (x.clase !== 'columna') return null;
      const { tabla, columna } = resolver(x, this.ambito);
      return this.ambito.tablas[tabla]!.tabla.estadisticas().columnas[columna]!;
    };
    if (e.clase === 'logica') {
      const a = this.fraccion(e.izquierda);
      const b = this.fraccion(e.derecha);
      return e.operador === 'AND' ? a * b : a + b - a * b;
    }
    if (e.clase === 'no') return 1 - this.fraccion(e.operando);
    if (e.clase === 'esNulo') return estadistica(e.operando)?.fraccionNulos ?? FRACCION_DESCONOCIDA;
    if (e.clase === 'comparacion' && e.operador === '=') {
      // Se supone que cada valor del lado con menos variedad encuentra pareja en el otro.
      const distintos = Math.max(estadistica(e.izquierda)?.distintos ?? 0, estadistica(e.derecha)?.distintos ?? 0);
      if (tablasDe(e, this.ambito).size > 1 && distintos > 0) return 1 / distintos;
    }
    const acotada = tablasDe(e, this.ambito).size === 1 ? acotar(e, this.ambito) : null;
    if (!acotada) return FRACCION_DESCONOCIDA;
    const [t] = tablasDe(e, this.ambito);
    return fraccionAcotacion(this.ambito.tablas[t!]!.tabla.estadisticas().columnas[acotada.columna]!, acotada.acotacion);
  }

  /** Une varias condiciones en una sola función y deja su texto para el plan. */
  private filtro(condiciones: readonly Conjuncion[]): { condicion: Condicion | null; detalles: string[] } {
    if (condiciones.length === 0) return { condicion: null, detalles: [] };
    const partes = condiciones.map((c) => compilarCondicion(c.expresion, this.ambito));
    return {
      condicion: (tupla) => partes.every((parte) => parte(tupla) === true),
      detalles: [`Se queda con ${condiciones.map((c) => textoConjuncion(c.expresion)).join(' AND ')}`],
    };
  }
}

interface Igualdad {
  condicion: Conjuncion;
  /** Lado que se calcula con las tablas ya unidas. */
  fuera: Expresion;
  /** Lado que depende solo de la tabla nueva. */
  dentro: Expresion;
}

function separarAnd(e: Expresion): Expresion[] {
  return e.clase === 'logica' && e.operador === 'AND' ? [...separarAnd(e.izquierda), ...separarAnd(e.derecha)] : [e];
}

function textoConjuncion(e: Expresion): string {
  return e.clase === 'logica' ? `(${escribir(e)})` : escribir(e);
}

function nombreTabla(nombre: string, alias: string): string {
  return nombre === alias ? nombre : `${nombre} (${alias})`;
}

function comoRangos(acotacion: Acotacion): Rango[] {
  if (acotacion.clase === 'rango') return [acotacion.rango];
  return acotacion.valores.map((valor) => {
    const limite = { valor, incluido: true };
    return { desde: limite, hasta: limite };
  });
}

function describirAcotacion(columna: string, acotacion: Acotacion): string {
  if (acotacion.clase === 'puntos') {
    const { valores } = acotacion;
    if (valores.length === 0) return 'ningún valor puede cumplir la condición';
    if (valores.length === 1) return `${columna} = ${literal(valores[0]!)}`;
    return `${columna} en ${valores.length} valores`;
  }
  const { desde, hasta } = acotacion.rango;
  const partes = [];
  if (desde) partes.push(`${columna} ${desde.incluido ? '>=' : '>'} ${literal(desde.valor)}`);
  if (hasta) partes.push(`${columna} ${hasta.incluido ? '<=' : '<'} ${literal(hasta.valor)}`);
  return partes.join(' y ');
}

