import { Almacen } from './almacen';
import { enHexadecimal } from './crdt/huella';
import type { Operacion } from './crdt/operaciones';
import { Replica } from './crdt/replica';
import { dibujoInicial } from './escena';
import { otraPersona, type Persona } from './paleta';
import { descodificar, codificar, type Presencia } from './red/mensajes';
import { EnlacePestanas } from './red/pestanas';
import { RedSimulada } from './red/red-simulada';
import { Sincronizador } from './red/sincronizador';

const CLAVE_DOCUMENTO = 'pizarra:documento';
const CLAVE_CORTES = 'pizarra:cortes';
const PERSONAS: readonly Persona[] = ['ana', 'leo'];

export type Via = 'propia' | 'red' | 'pestana';

export interface Avisos {
  /** Hay un documento nuevo en pantalla: al abrir, al empezar de cero o porque lo ha hecho otra pestaña. */
  alAbrir(): void;
  alCambiar(persona: Persona, ops: readonly Operacion[], via: Via): void;
  /** A `persona` le llega dónde está la otra. */
  alVer(persona: Persona, presencia: Presencia): void;
  alConectar(persona: Persona, conectada: boolean): void;
}

interface Participante {
  replica: Replica;
  red: Sincronizador;
  pestanas: EnlacePestanas;
  canal: BroadcastChannel;
  turno: number;
  ultimoTurno: number;
}

/** Une las piezas sin saber nada de la pantalla: dos réplicas, su red, las otras pestañas y el disco. */
export class Sesion {
  readonly red = new RedSimulada({ latencia: 120, variacion: 80, perdida: 0.05, duplicados: 0.05 }, Math.random);
  private documento = '';
  private participantes!: Record<Persona, Participante>;
  private readonly cortes: Set<Persona>;
  private readonly control = new BroadcastChannel('pizarra');

  private constructor(private readonly almacen: Almacen, private readonly avisos: Avisos) {
    this.cortes = new Set(PERSONAS.filter((p) => (leer(CLAVE_CORTES) ?? '').includes(p)));
    for (const persona of this.cortes) this.red.cortar(persona);
    this.control.onmessage = ({ data }) => void this.cargar(String(data));
    setInterval(() => this.red.avanzar(performance.now()), 20);
    setInterval(() => PERSONAS.forEach((p) => this.participantes[p].red.latido()), 200);
  }

  static async abrir(avisos: Avisos): Promise<Sesion> {
    const sesion = new Sesion(await Almacen.abrir(), avisos);
    await sesion.cargar(leer(CLAVE_DOCUMENTO) ?? nombrar('dibujo'));
    return sesion;
  }

  replica(persona: Persona): Replica {
    return this.participantes[persona].replica;
  }

  conectada(persona: Persona): boolean {
    return !this.cortes.has(persona);
  }

  get guarda(): boolean {
    return this.almacen.guarda;
  }

  /** Aísla a una persona de todo: de la otra pizarra y también de las demás pestañas. */
  cortar(persona: Persona): void {
    if (this.cortes.has(persona)) return;
    this.cortes.add(persona);
    this.red.cortar(persona);
    this.participantes[persona].red.conectado = false;
    this.participantes[persona].pestanas.conectado = false;
    this.recordarCortes();
    this.avisos.alConectar(persona, false);
  }

  restablecer(persona: Persona): void {
    if (!this.cortes.delete(persona)) return;
    this.red.restablecer(persona);
    this.recordarCortes();
    this.avisos.alConectar(persona, true);
    this.participantes[persona].pestanas.conectado = true;
    this.participantes[persona].pestanas.saludar();
    this.participantes[persona].red.reanudar();
  }

  contarPresencia(persona: Persona, cursor: Presencia['cursor'], arrastre: Presencia['arrastre']): void {
    if (!this.conectada(persona)) return;
    const presencia: Presencia = { turno: ++this.participantes[persona].turno, cursor, arrastre };
    this.red.enviar(persona, otraPersona(persona), codificar({ tipo: 'presencia', presencia }), performance.now());
  }

  /** Documento nuevo, en esta pestaña y en las demás. El anterior se borra del disco. */
  async empezarDeCero(con: 'dibujo' | 'blanco'): Promise<void> {
    const documento = nombrar(con);
    escribir(CLAVE_DOCUMENTO, documento);
    await this.cargar(documento);
    this.control.postMessage(documento);
  }

  private async cargar(documento: string): Promise<void> {
    const [deAna, deLeo] = await Promise.all([this.almacen.leer(documento, 'ana'), this.almacen.leer(documento, 'leo')]);
    if (this.participantes) for (const p of PERSONAS) this.participantes[p].canal.close();
    this.red.vaciar();
    this.documento = documento;
    escribir(CLAVE_DOCUMENTO, documento);
    this.participantes = { ana: this.preparar('ana', deAna), leo: this.preparar('leo', deLeo) };
    void this.almacen.conservarSolo(documento);
    this.avisos.alAbrir();
    for (const p of PERSONAS) this.participantes[p].pestanas.saludar();
  }

  private preparar(persona: Persona, guardadas: Operacion[]): Participante {
    /*
     * Cada apertura es una réplica nueva. Reutilizar el nombre sería peligroso: si la pestaña
     * se cerró antes de guardar una operación ya enviada, su número se repetiría con otro contenido.
     */
    const replica = new Replica(`${persona}-${alAzar()}`);
    if (guardadas.length > 0) replica.recibir(guardadas);
    else if (this.documento.startsWith('dibujo')) {
      const iniciales = dibujoInicial();
      replica.recibir(iniciales);
      this.almacen.anotar(this.documento, persona, iniciales);
    }

    const canal = new BroadcastChannel(`pizarra:${this.documento}:${persona}`);
    const pestanas = new EnlacePestanas(replica, canal, (nuevas) => this.repartir(persona, nuevas, 'pestana'));
    const red = new Sincronizador(
      replica,
      (texto) => this.red.enviar(persona, otraPersona(persona), texto, performance.now()),
      () => performance.now(),
      () => 400 + 2 * (this.red.condiciones.latencia + this.red.condiciones.variacion),
    );
    const conectada = this.conectada(persona);
    red.conectado = conectada;
    pestanas.conectado = conectada;

    const participante: Participante = { replica, red, pestanas, canal, turno: 0, ultimoTurno: 0 };
    replica.alCambiar((ops, origen) => {
      // Un gesto a medias puede acabar cuando ya hay otro documento: lo suyo no se mezcla.
      const vigente = this.participantes[persona].replica === replica;
      if (origen === 'propio' && vigente) this.repartir(persona, ops, 'propia');
    });
    this.red.conectar(persona, (texto) => this.atenderRed(persona, participante, texto));
    return participante;
  }

  private atenderRed(persona: Persona, participante: Participante, texto: string): void {
    const mensaje = descodificar(texto);
    if (!mensaje) return;
    if (mensaje.tipo === 'presencia') {
      if (mensaje.presencia.turno <= participante.ultimoTurno) return;
      participante.ultimoTurno = mensaje.presencia.turno;
      this.avisos.alVer(persona, mensaje.presencia);
      return;
    }
    const nuevas = participante.red.recibir(mensaje);
    if (nuevas.length > 0) this.repartir(persona, nuevas, 'red');
  }

  /** Lo nuevo se guarda, se enseña y sigue camino por todos los enlaces menos por el que vino. */
  private repartir(persona: Persona, ops: readonly Operacion[], via: Via): void {
    const { red, pestanas } = this.participantes[persona];
    this.almacen.anotar(this.documento, persona, ops);
    if (via !== 'red') red.difundir(ops);
    if (via !== 'pestana') pestanas.difundir(ops);
    this.avisos.alCambiar(persona, ops, via);
  }

  private recordarCortes(): void {
    escribir(CLAVE_CORTES, [...this.cortes].join());
  }
}

/** Ocho cifras hexadecimales. `randomUUID` no existe en páginas sin https, y así se puede probar en la red local. */
const alAzar = (): string => enHexadecimal(crypto.getRandomValues(new Uint32Array(1))[0]!);
const nombrar = (tipo: 'dibujo' | 'blanco'): string => `${tipo}-${alAzar()}`;

/* localStorage puede estar bloqueado; entonces simplemente no se recuerda nada. */
function leer(clave: string): string | null {
  try { return localStorage.getItem(clave); } catch { return null; }
}
function escribir(clave: string, valor: string): void {
  try { localStorage.setItem(clave, valor); } catch { /* sin almacenamiento */ }
}
