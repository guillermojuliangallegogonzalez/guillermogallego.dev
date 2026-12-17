import { computed, inject, Service, signal } from '@angular/core';
import { costeBlandas } from '../motor/coste';
import {
  ausenciasImposibles,
  borradorDeEjemplo,
  problemaDeEjemplo,
  SEMILLA_INICIAL,
} from '../motor/ejemplo';
import {
  explicarIncumplimiento,
  explicarMotivos,
  nombreDia,
  NOMBRE_TURNO,
  plural,
} from '../motor/explicar';
import { Progreso } from '../motor/optimizar';
import { celdasDe, Incumplimiento, revisar } from '../motor/revisar';
import {
  Cuadrante,
  LIBRE,
  Pesos,
  Problema,
  SIN_FIJAR,
  Turno,
  TURNOS,
  TurnoTrabajado,
} from '../motor/tipos';
import { buscarImposibles, motivosDelHueco } from '../motor/viabilidad';
import { Motor } from './motor';

const ITERACIONES = 12_000_000;
const TANDA = 100_000;
const MAX_HISTORIAL = 60;
/** La cuadrícula se repinta unas tres veces por segundo: se ve cómo se ordena sin que parpadee. */
const MS_ENTRE_REPINTADOS = 300;

/** Casilla activa. Las filas posteriores a la última persona son las de cobertura. */
export interface Casilla {
  readonly fila: number;
  readonly dia: number;
}

export interface PuntoDeCurva {
  readonly iteracion: number;
  readonly coste: number;
  readonly mejor: number;
}

export interface Resultado {
  readonly tipo: 'completo' | 'con-fallos' | 'detenido' | 'error';
  readonly segundos: number;
  readonly cambios: number;
}

/** Lo que se guarda para deshacer. */
interface Instantanea {
  readonly cuadrante: Cuadrante;
  readonly fijados: Int8Array;
  readonly ausencias: Uint8Array;
  readonly pesos: Pesos;
}

function instantaneaInicial(): Instantanea {
  const { fijados, ausencias, pesos } = problemaDeEjemplo();
  return { cuadrante: borradorDeEjemplo(), fijados, ausencias, pesos };
}

function conValor<T extends Uint8Array | Int8Array>(lista: T, indice: number, valor: number): T {
  const copia = lista.slice() as T;
  copia[indice] = valor;
  return copia;
}

/** Estado único de la aplicación. Todo lo que se puede calcular a partir de otra señal es `computed`. */
@Service()
export class Estado {
  private readonly motor = inject(Motor);
  private readonly base = problemaDeEjemplo();

  private readonly datos = signal<Instantanea>(instantaneaInicial());
  private readonly historial = signal<readonly Instantanea[]>([]);
  /** Cuadrante que está probando el motor, o null si está parado. */
  private readonly enVivo = signal<Cuadrante | null>(null);
  private pesoEnGesto: keyof Pesos | null = null;

  readonly personas = this.base.personas;
  readonly dias = this.base.dias;

  readonly semilla = signal(SEMILLA_INICIAL);
  readonly ocupado = signal(false);
  readonly avance = signal(0);
  readonly curva = signal<readonly PuntoDeCurva[]>([]);
  readonly resultado = signal<Resultado | null>(null);
  readonly activa = signal<Casilla>({ fila: 0, dia: 0 });
  readonly panelAbierto = signal(false);
  /** Texto para la región aria-live. */
  readonly anuncio = signal('');

  readonly problema = computed<Problema>(() => {
    const { fijados, ausencias, pesos } = this.datos();
    return { ...this.base, fijados, ausencias, pesos };
  });
  readonly pesos = computed(() => this.datos().pesos);
  readonly cuadrante = computed(() => this.enVivo() ?? this.datos().cuadrante);
  readonly revision = computed(() => revisar(this.problema(), this.cuadrante()));
  readonly incumplimientos = computed(() => this.revision().incumplimientos);
  readonly costeBlandas = computed(() => costeBlandas(this.revision().desglose, this.pesos()));
  readonly imposibles = computed(() => buscarImposibles(this.problema()));
  readonly puedeDeshacer = computed(() => this.historial().length > 0 && !this.ocupado());

  readonly celdasConFallo = computed(() => {
    const celdas = this.incumplimientos().flatMap((i) => celdasDe(i, this.dias.length));
    return new Set(celdas);
  });

  /** Índice de la celda activa, o null si es una casilla de cobertura. */
  readonly celdaActiva = computed(() => {
    const { fila, dia } = this.activa();
    return fila < this.personas.length ? fila * this.dias.length + dia : null;
  });

  /** Para la celda activa, cuántos incumplimientos habría con cada turno. */
  readonly alternativas = computed(() => {
    const celda = this.celdaActiva();
    if (celda === null || this.ocupado()) return [];
    const ahora = this.incumplimientos().length;
    return TURNOS.map((turno) => ({
      turno,
      elegido: this.cuadrante()[celda] === turno,
      diferencia:
        revisar(this.problema(), conValor(this.cuadrante(), celda, turno)).incumplimientos.length -
        ahora,
    }));
  });

  /** Frases que explican la casilla activa. */
  readonly explicacion = computed<readonly string[]>(() => {
    const { fila, dia } = this.activa();
    const problema = this.problema();
    if (fila >= this.personas.length) {
      const turno = (fila - this.personas.length + 1) as TurnoTrabajado;
      const hueco = this.incumplimientos().find(
        (i) => i.regla === 'cobertura' && i.dia === dia && i.turno === turno,
      );
      if (!hueco) return [];
      return [
        explicarIncumplimiento(problema, hueco),
        ...explicarMotivos(problema, motivosDelHueco(problema, this.cuadrante(), dia, turno)),
      ];
    }
    return this.fallosDe(fila, dia).map((i) => explicarIncumplimiento(problema, i));
  });

  poner(celda: number, turno: Turno): void {
    if (this.ocupado()) return;
    const { cuadrante, fijados } = this.datos();
    if (cuadrante[celda] !== turno || fijados[celda] !== turno) {
      this.guardar({
        cuadrante: conValor(cuadrante, celda, turno),
        fijados: conValor(fijados, celda, turno),
      });
    }
    this.anunciarCelda(celda);
  }

  alternarFijado(celda: number): void {
    if (this.ocupado()) return;
    const { cuadrante, fijados } = this.datos();
    this.guardar({
      fijados: conValor(
        fijados,
        celda,
        fijados[celda] === SIN_FIJAR ? cuadrante[celda] : SIN_FIJAR,
      ),
    });
    this.anunciarCelda(celda);
  }

  /** Marcar una ausencia deja el día libre y suelta el turno que estuviera fijado. */
  alternarAusencia(celda: number): void {
    if (this.ocupado()) return;
    const { cuadrante, fijados, ausencias } = this.datos();
    if (ausencias[celda]) {
      this.guardar({ ausencias: conValor(ausencias, celda, 0) });
    } else {
      this.guardar({
        ausencias: conValor(ausencias, celda, 1),
        cuadrante: conValor(cuadrante, celda, LIBRE),
        fijados: conValor(fijados, celda, SIN_FIJAR),
      });
    }
    this.anunciarCelda(celda);
  }

  /** Arrastrar un deslizador cuenta como un solo paso al deshacer. */
  cambiarPeso(clave: keyof Pesos, valor: number): void {
    if (this.ocupado()) return;
    const pesos = { ...this.pesos(), [clave]: valor };
    if (this.pesoEnGesto === clave) this.datos.update((d) => ({ ...d, pesos }));
    else this.guardar({ pesos });
    this.pesoEnGesto = clave;
  }

  terminarGesto(): void {
    this.pesoEnGesto = null;
  }

  deshacer(): void {
    const anterior = this.historial().at(-1);
    if (!anterior || this.ocupado()) return;
    this.historial.update((h) => h.slice(0, -1));
    this.datos.set(anterior);
    this.olvidarResultado();
    this.anuncio.set(`Deshecho. ${this.recuento()}`);
  }

  volverAlBorrador(): void {
    if (this.ocupado()) return;
    this.guardar(instantaneaInicial());
    this.anuncio.set(`Borrador inicial. ${this.recuento()}`);
  }

  probarCasoImposible(): void {
    if (this.ocupado()) return;
    this.guardar({ ...instantaneaInicial(), ausencias: ausenciasImposibles(this.base) });
    this.anuncio.set('El sábado 23 hay ahora 8 personas ausentes. Ese día no se puede cubrir.');
  }

  async cuadrar(sinMovimiento: boolean): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(true);
    this.avance.set(0);
    this.curva.set([]);
    this.resultado.set(null);
    this.anuncio.set('Cuadrando turnos…');

    const inicio = performance.now();
    let ultimoRepintado = -Infinity;
    const alProgresar = (p: Progreso) => {
      this.avance.set(p.iteracion / p.iteraciones);
      this.curva.update((puntos) => [
        ...puntos,
        { iteracion: p.iteracion, coste: p.coste, mejor: p.mejorCoste },
      ]);
      const ahora = performance.now();
      if (!sinMovimiento && ahora - ultimoRepintado >= MS_ENTRE_REPINTADOS) {
        ultimoRepintado = ahora;
        this.enVivo.set(p.cuadrante);
      }
    };

    try {
      const opciones = { semilla: this.semilla(), iteraciones: ITERACIONES, tanda: TANDA };
      const { progreso, detenido } = await this.motor.cuadrar(
        this.problema(),
        this.datos().cuadrante,
        opciones,
        alProgresar,
      );
      this.guardar({ cuadrante: progreso.mejor });
      this.resultado.set({
        tipo: detenido ? 'detenido' : progreso.mejorDuras > 0 ? 'con-fallos' : 'completo',
        segundos: (performance.now() - inicio) / 1000,
        cambios: progreso.iteracion,
      });
    } catch (error) {
      console.error(error);
      this.resultado.set({ tipo: 'error', segundos: 0, cambios: 0 });
    } finally {
      this.enVivo.set(null);
      this.ocupado.set(false);
    }
    const final = this.resultado()!;
    this.anuncio.set(
      final.tipo === 'error'
        ? 'El motor no ha podido arrancar. La cuadrícula sigue como estaba.'
        : `${final.tipo === 'detenido' ? 'Detenido' : 'Terminado'}. ${this.recuento()}`,
    );
  }

  detener(): void {
    this.motor.detener();
  }

  /** Incumplimientos que tocan a esa celda, los de su persona y los de cobertura de su día. */
  private fallosDe(persona: number, dia: number): Incumplimiento[] {
    const celda = persona * this.dias.length + dia;
    const propios = this.incumplimientos().filter(
      (i) =>
        celdasDe(i, this.dias.length).includes(celda) ||
        (i.regla === 'maximo' && i.persona === persona),
    );
    return [
      ...propios,
      ...this.incumplimientos().filter((i) => i.regla === 'cobertura' && i.dia === dia),
    ];
  }

  private guardar(cambios: Partial<Instantanea>): void {
    this.terminarGesto();
    const previo = this.datos();
    this.historial.update((h) => [...h, previo].slice(-MAX_HISTORIAL));
    this.datos.set({ ...previo, ...cambios });
    this.olvidarResultado();
  }

  private olvidarResultado(): void {
    this.resultado.set(null);
  }

  private anunciarCelda(celda: number): void {
    const persona = Math.floor(celda / this.dias.length);
    const dia = celda % this.dias.length;
    const { cuadrante, fijados, ausencias } = this.datos();
    const partes = [
      ausencias[celda] ? 'ausente' : '',
      ausencias[celda] && cuadrante[celda] === LIBRE ? '' : NOMBRE_TURNO[cuadrante[celda] as Turno],
      fijados[celda] === SIN_FIJAR ? '' : 'fijado',
    ].filter(Boolean);
    const fallos = this.fallosDe(persona, dia).map((i) =>
      explicarIncumplimiento(this.problema(), i),
    );
    this.anuncio.set(
      `${this.personas[persona].nombre}, ${nombreDia(this.problema(), dia)}: ${partes.join(', ')}. ${fallos.join(' ') || 'No incumple ninguna regla.'}`,
    );
  }

  private recuento(): string {
    const n = this.incumplimientos().length;
    return n === 0
      ? 'Se cumplen todas las reglas duras.'
      : `Quedan ${plural(n, 'incumplimiento', 'incumplimientos')}.`;
  }
}
