import { esVisible, type Documento } from './documento';
import type { Accion, Id, Operacion, Propiedad, Propiedades } from './operaciones';
import type { Registro, Sello } from './sello';

/** Lo que hay que recordar de un cambio propio para poder darle la vuelta. */
export type Vuelta =
  | { tipo: 'creado'; objeto: Id }
  | { tipo: 'borrado'; objeto: Id }
  | { tipo: 'escrito'; objeto: Id; prop: Propiedad; antes: Registro<Propiedades[Propiedad]>; sello: Sello };

const clave = (s: Sello): string => `${s.reloj}@${s.replica}`;

/**
 * Deshacer por persona. No rebobina el documento: emite operaciones nuevas que compensan
 * las propias, y por eso se sincroniza como cualquier otro cambio. Si otra persona ha
 * tocado después lo mismo, ese paso se salta: su trabajo no se toca.
 */
export class Historial {
  private readonly pasos: Vuelta[][] = [];
  /** Al restaurar un valor se escribe con sello nuevo; aquí se apunta de qué sello es copia. */
  private readonly copias = new Map<string, Sello>();

  constructor(
    private readonly replica: string,
    private readonly documento: Documento,
    private readonly emitir: (accion: Accion) => Operacion,
  ) {}

  get vacio(): boolean {
    return this.pasos.length === 0;
  }

  apuntar(paso: Vuelta[]): void {
    if (paso.length > 0) this.pasos.push(paso);
  }

  /** Deshace el último paso que todavía tenga efecto. Devuelve las operaciones emitidas. */
  deshacer(): Operacion[] {
    for (let paso = this.pasos.pop(); paso; paso = this.pasos.pop()) {
      const emitidas = paso.flatMap((vuelta) => this.darLaVuelta(vuelta) ?? []);
      if (emitidas.length > 0) return emitidas;
    }
    return [];
  }

  private darLaVuelta(vuelta: Vuelta): Operacion | null {
    const objeto = this.documento.objetos.get(vuelta.objeto);
    if (!objeto) return null;

    if (vuelta.tipo === 'borrado') {
      return objeto.lapidas.has(this.replica)
        ? this.emitir({ tipo: 'lapida', objeto: objeto.id, puesta: false })
        : null;
    }
    if (!esVisible(objeto)) return null;

    if (vuelta.tipo === 'creado') {
      // Se mira el sello de origen: un valor ajeno que yo haya restaurado sigue siendo ajeno.
      const tocadoPorOtro = Object.values(objeto.registros)
        .some((r) => this.original(r.sello).replica !== this.replica);
      return tocadoPorOtro ? null : this.emitir({ tipo: 'lapida', objeto: objeto.id, puesta: true });
    }

    const actual = objeto.registros[vuelta.prop].sello;
    if (clave(this.original(actual)) !== clave(this.original(vuelta.sello))) return null;
    const op = this.emitir({
      tipo: 'poner', objeto: objeto.id, prop: vuelta.prop, valor: vuelta.antes.valor,
    } as Accion);
    this.copias.set(clave(op), vuelta.antes.sello);
    return op;
  }

  private original(sello: Sello): Sello {
    let origen = sello;
    for (let copia = this.copias.get(clave(origen)); copia; copia = this.copias.get(clave(origen))) origen = copia;
    return origen;
  }
}
