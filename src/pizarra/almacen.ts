import { idDe, type Operacion } from './crdt/operaciones';
import { aTexto, desdeTexto } from './crdt/serie';
import type { Persona } from './paleta';

const BASE = 'pizarra';
const LOTES = 'lotes';
const ESPERA = 150;

interface Lote { dueno: string; texto: string }

const prometer = <T>(peticion: IDBRequest<T>): Promise<T> =>
  new Promise((bien, mal) => {
    peticion.onsuccess = () => bien(peticion.result);
    peticion.onerror = () => mal(peticion.error);
  });

/**
 * Guarda en IndexedDB la bitácora de cada persona por separado: si Ana recarga sin
 * conexión, sus cambios siguen siendo solo suyos. Se añade al final, por lotes, y no se
 * reescribe nada salvo al abrir, cuando los lotes se juntan en uno.
 */
export class Almacen {
  private readonly pendientes = new Map<string, Operacion[]>();
  private temporizador: number | undefined;

  private constructor(private readonly base: IDBDatabase | null) {
    addEventListener('pagehide', () => this.volcar());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.volcar(); });
  }

  /** Si el navegador no deja guardar (por ejemplo, en algunas ventanas privadas), funciona solo en memoria. */
  static async abrir(): Promise<Almacen> {
    try {
      const peticion = indexedDB.open(BASE, 1);
      peticion.onupgradeneeded = () => {
        peticion.result.createObjectStore(LOTES, { autoIncrement: true }).createIndex('dueno', 'dueno');
      };
      return new Almacen(await prometer(peticion));
    } catch {
      return new Almacen(null);
    }
  }

  get guarda(): boolean {
    return this.base !== null;
  }

  async leer(documento: string, persona: Persona): Promise<Operacion[]> {
    if (!this.base) return [];
    const dueno = `${documento}/${persona}`;
    const lotes = this.base.transaction(LOTES, 'readwrite').objectStore(LOTES);
    const claves = await prometer(lotes.index('dueno').getAllKeys(dueno));
    const guardados = await prometer<Lote[]>(lotes.index('dueno').getAll(dueno));
    // Dos pestañas guardan lo mismo cada una por su lado: aquí se quitan las repetidas.
    const unicas = new Map(guardados.flatMap((lote) => desdeTexto(lote.texto)).map((op) => [idDe(op), op]));
    const ops = [...unicas.values()];
    if (claves.length > 1) {
      for (const clave of claves) lotes.delete(clave);
      lotes.add({ dueno, texto: aTexto(ops) } satisfies Lote);
    }
    return ops;
  }

  anotar(documento: string, persona: Persona, ops: readonly Operacion[]): void {
    if (!this.base || ops.length === 0) return;
    const dueno = `${documento}/${persona}`;
    this.pendientes.set(dueno, [...(this.pendientes.get(dueno) ?? []), ...ops]);
    this.temporizador ??= window.setTimeout(() => this.volcar(), ESPERA);
  }

  /** Borra lo guardado de cualquier documento que no sea este. */
  async conservarSolo(documento: string): Promise<void> {
    if (!this.base) return;
    const lotes = this.base.transaction(LOTES, 'readwrite').objectStore(LOTES);
    const guardados = await prometer<Lote[]>(lotes.getAll());
    const claves = await prometer(lotes.getAllKeys());
    claves.forEach((clave, i) => {
      if (!guardados[i]?.dueno.startsWith(`${documento}/`)) lotes.delete(clave);
    });
  }

  private volcar(): void {
    clearTimeout(this.temporizador);
    this.temporizador = undefined;
    if (!this.base || this.pendientes.size === 0) return;
    const lotes = this.base.transaction(LOTES, 'readwrite').objectStore(LOTES);
    for (const [dueno, ops] of this.pendientes) lotes.add({ dueno, texto: aTexto(ops) } satisfies Lote);
    this.pendientes.clear();
  }
}
