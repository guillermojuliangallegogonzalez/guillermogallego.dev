import { Documento, esVisible } from './documento';
import { Historial } from './historial';
import { idDe, leerId, type Accion, type Color, type Id, type Operacion, type Propiedad, type Propiedades } from './operaciones';
import { compararSellos } from './sello';
import type { Version } from './version';

export type Origen = 'propio' | 'ajeno';
type Oyente = (ops: readonly Operacion[], origen: Origen) => void;

/**
 * Copia completa del documento que funciona sola. Los cambios propios se aplican al
 * momento, sin pedir permiso a nadie; los ajenos se incorporan cuando llegan, en
 * cualquier orden y aunque lleguen repetidos.
 */
export class Replica {
  readonly documento = new Documento();
  /** Todas las operaciones aplicadas, por réplica y sin huecos: la número n está en la posición n-1. */
  private readonly bitacora = new Map<string, Operacion[]>();
  /** Operaciones que han llegado antes que otra de la que dependen. */
  private readonly enEspera = new Map<Id, Operacion>();
  private readonly historial: Historial;
  private readonly oyentes = new Set<Oyente>();
  private reloj = 0;

  constructor(readonly id: string) {
    this.historial = new Historial(id, this.documento, (accion) => this.emitir(accion));
  }

  // --- Sincronización -------------------------------------------------------

  get version(): Version {
    return Object.fromEntries([...this.bitacora].map(([replica, ops]) => [replica, ops.length]));
  }

  get esperando(): number {
    return this.enEspera.size;
  }

  /** Operaciones que le faltan a quien tenga esa versión, en orden de sello. */
  faltantes(version: Version): Operacion[] {
    return [...this.bitacora]
      .flatMap(([replica, ops]) => ops.slice(version[replica] ?? 0))
      .sort(compararSellos);
  }

  /** Incorpora operaciones ajenas y devuelve solo las que eran nuevas y ya se han aplicado. */
  recibir(ops: readonly Operacion[]): Operacion[] {
    for (const op of ops) {
      if (!this.tengo(op.replica, op.sec)) this.enEspera.set(idDe(op), op);
    }
    const aplicadas: Operacion[] = [];
    let avanza = this.enEspera.size > 0;
    while (avanza) {
      avanza = false;
      for (const op of [...this.enEspera.values()].sort(compararSellos)) {
        if (!this.sePuedeAplicar(op)) continue;
        this.enEspera.delete(idDe(op));
        this.incorporar(op);
        aplicadas.push(op);
        avanza = true;
      }
    }
    if (aplicadas.length > 0) this.avisar(aplicadas, 'ajeno');
    return aplicadas;
  }

  alCambiar(oyente: Oyente): () => void {
    this.oyentes.add(oyente);
    return () => this.oyentes.delete(oyente);
  }

  private tengo(replica: string, sec: number): boolean {
    return (this.bitacora.get(replica)?.length ?? 0) >= sec;
  }

  /**
   * Una operación depende de la anterior de su misma réplica y de la creación del objeto
   * que cambia. Con eso basta: entre escrituras de réplicas distintas ya decide el sello.
   */
  private sePuedeAplicar(op: Operacion): boolean {
    if (!this.tengo(op.replica, op.sec - 1)) return false;
    if (op.tipo === 'crear') return true;
    const creacion = leerId(op.objeto);
    return this.tengo(creacion.replica, creacion.sec);
  }

  private incorporar(op: Operacion): void {
    this.documento.aplicar(op);
    this.reloj = Math.max(this.reloj, op.reloj);
    const propias = this.bitacora.get(op.replica);
    if (propias) propias.push(op);
    else this.bitacora.set(op.replica, [op]);
  }

  private emitir(accion: Accion): Operacion {
    const sec = (this.bitacora.get(this.id)?.length ?? 0) + 1;
    const op: Operacion = { replica: this.id, sec, reloj: this.reloj + 1, ...accion };
    this.incorporar(op);
    this.avisar([op], 'propio');
    return op;
  }

  private avisar(ops: readonly Operacion[], origen: Origen): void {
    for (const oyente of this.oyentes) oyente(ops, origen);
  }

  // --- Edición --------------------------------------------------------------

  crearTrazo(color: Color): Id {
    return this.crear('trazo', { posicion: [0, 0], color, texto: '' });
  }

  crearNota(posicion: Propiedades['posicion'], texto: string, color: Color): Id {
    return this.crear('nota', { posicion, color, texto });
  }

  alargarTrazo(objeto: Id, puntos: readonly number[]): void {
    if (puntos.length > 0) this.emitir({ tipo: 'puntos', objeto, puntos });
  }

  /** Cambia una propiedad. Si ya tenía ese valor no emite nada. */
  poner<P extends Propiedad>(objeto: Id, prop: P, valor: Propiedades[P]): Operacion | null {
    const antes = this.documento.objetos.get(objeto)?.registros[prop];
    if (!antes || JSON.stringify(antes.valor) === JSON.stringify(valor)) return null;
    const op = this.emitir({ tipo: 'poner', objeto, prop, valor } as Accion);
    this.historial.apuntar([{ tipo: 'escrito', objeto, prop, antes, sello: op }]);
    return op;
  }

  traerAlFrente(objeto: Id): void {
    const alta = this.documento.capaMasAlta();
    if (this.documento.visibles().at(-1)?.id !== objeto) this.poner(objeto, 'capa', alta + 1);
  }

  /** Borra varios objetos a la vez; deshacer los recupera todos de un golpe. */
  borrar(objetos: readonly Id[]): void {
    const borrables = objetos.filter((id) => {
      const objeto = this.documento.objetos.get(id);
      return objeto !== undefined && esVisible(objeto);
    });
    for (const objeto of borrables) this.emitir({ tipo: 'lapida', objeto, puesta: true });
    this.historial.apuntar(borrables.map((objeto) => ({ tipo: 'borrado', objeto })));
  }

  deshacer(): Operacion[] {
    return this.historial.deshacer();
  }

  get puedeDeshacer(): boolean {
    return !this.historial.vacio;
  }

  private crear(forma: 'trazo' | 'nota', props: Omit<Propiedades, 'capa'>): Id {
    const capa = this.documento.capaMasAlta() + 1;
    const objeto = idDe(this.emitir({ tipo: 'crear', forma, props: { ...props, capa } }));
    this.historial.apuntar([{ tipo: 'creado', objeto }]);
    return objeto;
  }
}
