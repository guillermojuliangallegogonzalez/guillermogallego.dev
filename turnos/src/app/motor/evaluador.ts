import { costePreferencia, costeTotal, cuadradosMinimos, desgloseVacio, totalDuras } from './coste';
import {
  Cuadrante,
  Desglose,
  LIBRE,
  NOCHE,
  Problema,
  respetaDescanso,
  Turno,
  TURNOS,
} from './tipos';

/**
 * Mantiene el coste de un cuadrante mientras cambia celda a celda.
 *
 * Cambiar una celda solo afecta a su día (cobertura) y a los días vecinos de esa persona
 * (descanso, racha, libres sueltos), más tres contadores por persona. En lugar de recorrer
 * las 196 celdas, se resta lo que aportaba ese entorno, se cambia el turno y se vuelve a sumar.
 *
 * `revisar()` calcula lo mismo desde cero y con otro código; las pruebas comparan los dos.
 */
export class Evaluador {
  readonly cuadrante: Cuadrante;
  readonly desglose: Desglose = desgloseVacio();

  private readonly dias: number;
  private readonly cobertura: Int32Array;
  private readonly turnosDe: Int32Array;
  private readonly nochesDe: Int32Array;
  private readonly findesDe: Int32Array;

  private totalNoches = 0;
  private totalFindes = 0;
  private cuadradosNoches = 0;
  private cuadradosFindes = 0;

  // Datos del problema aplanados: se consultan millones de veces.
  private readonly demanda: Int32Array;
  private readonly esFinde: Uint8Array;
  private readonly preferencia: Uint8Array;
  private readonly sinDescanso: Uint8Array;
  private readonly repartoMinimo: Int32Array;

  constructor(
    private readonly problema: Problema,
    inicial: Cuadrante,
  ) {
    const personas = problema.personas.length;
    this.dias = problema.dias.length;
    this.cuadrante = new Uint8Array(inicial.length);
    this.cobertura = new Int32Array(this.dias * 4);
    this.turnosDe = new Int32Array(personas);
    this.nochesDe = new Int32Array(personas);
    this.findesDe = new Int32Array(personas);

    this.demanda = Int32Array.from(problema.dias.flatMap((dia) => dia.demanda));
    this.esFinde = Uint8Array.from(problema.dias, (dia) => Number(dia.finde));
    this.preferencia = new Uint8Array(inicial.length * 4);
    for (let celda = 0; celda < inicial.length; celda++) {
      for (const turno of TURNOS) {
        const persona = Math.floor(celda / this.dias);
        this.preferencia[celda * 4 + turno] = costePreferencia(
          problema,
          persona,
          celda % this.dias,
          turno,
        );
      }
    }
    this.sinDescanso = Uint8Array.from({ length: 16 }, (_, i) =>
      Number(!respetaDescanso((i >> 2) as Turno, (i & 3) as Turno)),
    );
    this.repartoMinimo = Int32Array.from({ length: inicial.length + 1 }, (_, total) =>
      cuadradosMinimos(total, personas),
    );

    // Se parte de un cuadrante vacío, en el que falta toda la cobertura, y se coloca turno a turno.
    this.desglose.faltan = this.demanda.reduce((suma, n) => suma + n, 0);
    inicial.forEach((turno, celda) => this.cambiar(celda, turno as Turno));
  }

  get coste(): number {
    return costeTotal(this.desglose, this.problema.pesos);
  }

  get duras(): number {
    return totalDuras(this.desglose);
  }

  turnosDePersona(persona: number): number {
    return this.turnosDe[persona];
  }

  /** Cambia una celda y actualiza el desglose. Deshacer es volver a llamar con el turno anterior. */
  cambiar(celda: number, nuevo: Turno): void {
    const viejo = this.cuadrante[celda] as Turno;
    if (viejo === nuevo) return;
    const persona = (celda / this.dias) | 0;
    const dia = celda - persona * this.dias;

    this.contarEntorno(persona, dia, -1);
    this.cuadrante[celda] = nuevo;
    this.contarEntorno(persona, dia, 1);

    if (viejo !== LIBRE) this.quitarDeCobertura(dia * 4 + viejo);
    if (nuevo !== LIBRE) this.ponerEnCobertura(dia * 4 + nuevo);
    this.contarTurnos(persona, dia, viejo, nuevo);
  }

  /** Reglas que solo dependen de la persona y de los días cercanos a `dia`. */
  private contarEntorno(persona: number, dia: number, signo: 1 | -1): void {
    const { cuadrante, desglose, dias, problema, sinDescanso } = this;
    const fila = persona * dias;
    const celda = fila + dia;
    const turno = cuadrante[celda];

    desglose.preferencias += signo * this.preferencia[celda * 4 + turno];
    if (turno !== LIBRE && problema.ausencias[celda]) desglose.ausentes += signo;

    if (dia > 0) desglose.descanso += signo * sinDescanso[cuadrante[celda - 1] * 4 + turno];
    if (dia < dias - 1) desglose.descanso += signo * sinDescanso[turno * 4 + cuadrante[celda + 1]];

    let antes = 0;
    while (antes < dia && cuadrante[celda - antes - 1] !== LIBRE) antes++;
    let despues = 0;
    while (dia + despues < dias - 1 && cuadrante[celda + despues + 1] !== LIBRE) despues++;
    const max = problema.maxSeguidos;
    desglose.seguidos +=
      signo *
      (turno !== LIBRE
        ? Math.max(0, antes + 1 + despues - max)
        : Math.max(0, antes - max) + Math.max(0, despues - max));

    for (let d = Math.max(1, dia - 1); d <= Math.min(dias - 2, dia + 1); d++) {
      const c = fila + d;
      if (
        cuadrante[c] === LIBRE &&
        cuadrante[c - 1] !== LIBRE &&
        cuadrante[c + 1] !== LIBRE &&
        !problema.ausencias[c]
      ) {
        desglose.libresSueltos += signo;
      }
    }
  }

  private quitarDeCobertura(puesto: number): void {
    if (this.cobertura[puesto]-- > this.demanda[puesto]) this.desglose.sobran--;
    else this.desglose.faltan++;
  }

  private ponerEnCobertura(puesto: number): void {
    if (this.cobertura[puesto]++ < this.demanda[puesto]) this.desglose.faltan--;
    else this.desglose.sobran++;
  }

  private contarTurnos(persona: number, dia: number, viejo: Turno, nuevo: Turno): void {
    const { desglose, problema } = this;

    const turnos = Number(nuevo !== LIBRE) - Number(viejo !== LIBRE);
    if (turnos !== 0) {
      const max = problema.personas[persona].maxTurnos;
      desglose.exceso -= Math.max(0, this.turnosDe[persona] - max);
      this.turnosDe[persona] += turnos;
      desglose.exceso += Math.max(0, this.turnosDe[persona] - max);

      if (this.esFinde[dia]) {
        // (n ± 1)² − n² = 1 ± 2n
        this.cuadradosFindes += 1 + 2 * turnos * this.findesDe[persona];
        this.findesDe[persona] += turnos;
        this.totalFindes += turnos;
        desglose.findes = this.cuadradosFindes - this.repartoMinimo[this.totalFindes];
      }
    }

    const noches = Number(nuevo === NOCHE) - Number(viejo === NOCHE);
    if (noches !== 0) {
      this.cuadradosNoches += 1 + 2 * noches * this.nochesDe[persona];
      this.nochesDe[persona] += noches;
      this.totalNoches += noches;
      desglose.noches = this.cuadradosNoches - this.repartoMinimo[this.totalNoches];
    }
  }
}
