import { enHexadecimal, fnv1a } from './huella';
import { idDe, type Forma, type Id, type Operacion, type Propiedad, type Propiedades } from './operaciones';
import { fundirRegistro, type Registro } from './sello';

export interface Objeto {
  readonly id: Id;
  /** Réplica que lo creó. */
  readonly autor: string;
  readonly forma: Forma;
  readonly registros: { [P in Propiedad]: Registro<Propiedades[P]> };
  /** Solo los trazos: x, y, grosor, x, y, grosor… */
  readonly puntos: number[];
  /**
   * Quién lo tiene borrado. Cada réplica pone y retira solo la suya, y el objeto
   * se ve mientras no quede ninguna: deshacer mi borrado no anula el tuyo.
   */
  readonly lapidas: Set<string>;
}

export const esVisible = (objeto: Objeto): boolean => objeto.lapidas.size === 0;

/**
 * Estado que resulta de aplicar operaciones. Para un mismo conjunto de operaciones el
 * resultado es siempre el mismo si se respetan dos reglas, que vigila `Replica`:
 * las de una misma réplica llegan en orden, y la creación de un objeto va antes que sus cambios.
 */
export class Documento {
  readonly objetos = new Map<Id, Objeto>();
  private readonly huellas = new Map<Id, string>();

  aplicar(op: Operacion): void {
    if (op.tipo === 'crear') {
      this.objetos.set(idDe(op), nuevoObjeto(op));
      return;
    }
    const objeto = this.objetos.get(op.objeto);
    if (!objeto) throw new Error(`${idDe(op)} cambia ${op.objeto}, que todavía no existe`);
    this.huellas.delete(objeto.id);
    switch (op.tipo) {
      case 'puntos':
        // Un trazo solo lo alarga quien lo empezó, así que no hay nada que ordenar.
        // Se ignora a cualquier otro: sus puntos caerían en distinto sitio en cada réplica.
        if (op.replica === objeto.autor) for (const n of op.puntos) objeto.puntos.push(n);
        break;
      case 'poner':
        escribir(objeto, op.prop, { valor: op.valor, sello: { reloj: op.reloj, replica: op.replica } });
        break;
      case 'lapida':
        // Los cambios siguen entrando aunque haya lápida: si se retira, el objeto vuelve al día.
        if (op.puesta) objeto.lapidas.add(op.replica);
        else objeto.lapidas.delete(op.replica);
        break;
    }
  }

  /** Objetos que se ven, de abajo arriba. */
  visibles(): Objeto[] {
    return [...this.objetos.values()].filter(esVisible).sort(compararCapas);
  }

  capaMasAlta(): number {
    let alta = 0;
    for (const { registros } of this.objetos.values()) alta = Math.max(alta, registros.capa.valor);
    return alta;
  }

  /** Resumen de todo el estado, lápidas y sellos incluidos. Solo recalcula los objetos que han cambiado. */
  huella(): string {
    let total = fnv1a('pizarra');
    for (const id of [...this.objetos.keys()].sort()) {
      let propia = this.huellas.get(id);
      if (propia === undefined) {
        propia = enHexadecimal(fnv1a(textoCanonico(this.objetos.get(id)!)));
        this.huellas.set(id, propia);
      }
      total = fnv1a(propia, total);
    }
    return enHexadecimal(total);
  }
}

function nuevoObjeto(op: Extract<Operacion, { tipo: 'crear' }>): Objeto {
  const sello = { reloj: op.reloj, replica: op.replica };
  const { posicion, color, texto, capa } = op.props;
  return {
    id: idDe(op),
    autor: op.replica,
    forma: op.forma,
    registros: {
      posicion: { valor: posicion, sello },
      color: { valor: color, sello },
      texto: { valor: texto, sello },
      capa: { valor: capa, sello },
    },
    puntos: [],
    lapidas: new Set(),
  };
}

function escribir<P extends Propiedad>(objeto: Objeto, prop: P, nuevo: Registro<Propiedades[Propiedad]>): void {
  // El tipo de `Operacion` ya empareja propiedad y valor; TypeScript no puede seguir esa pareja hasta aquí.
  const registros = objeto.registros as { [K in P]: Registro<Propiedades[K]> };
  registros[prop] = fundirRegistro(registros[prop], nuevo as Registro<Propiedades[P]>);
}

function compararCapas(a: Objeto, b: Objeto): number {
  return a.registros.capa.valor - b.registros.capa.valor || (a.id < b.id ? -1 : 1);
}

/** El mismo objeto produce el mismo texto en cualquier réplica, sin depender del orden de llegada. */
function textoCanonico(o: Objeto): string {
  const { posicion, color, texto, capa } = o.registros;
  const registros = [posicion, color, texto, capa].map((r) => [r.valor, r.sello.reloj, r.sello.replica]);
  return JSON.stringify([o.id, o.forma, registros, [...o.lapidas].sort(), o.puntos]);
}
