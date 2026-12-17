import { crearAzar } from './azar';
import { aplicarFijos, construir, esMovible } from './construir';
import { Evaluador } from './evaluador';
import { Cuadrante, Problema, Turno } from './tipos';

export interface Opciones {
  readonly semilla: number;
  /** Cambios que se prueban en total. Fijar cambios y no segundos hace el resultado reproducible. */
  readonly iteraciones: number;
  /** Cambios entre dos avisos de progreso. */
  readonly tanda: number;
}

export interface Progreso {
  readonly iteracion: number;
  readonly iteraciones: number;
  /** Solución que se está probando ahora. */
  readonly cuadrante: Cuadrante;
  readonly coste: number;
  /** Mejor solución encontrada hasta ahora. */
  readonly mejor: Cuadrante;
  readonly mejorCoste: number;
  readonly mejorDuras: number;
}

/**
 * Con pesos de 0 a 10, al principio se aceptan casi todos los empeoramientos de reglas blandas
 * y al final casi ninguno. Romper una regla dura cuesta 1000 y no se acepta en la práctica.
 */
const TEMPERATURA_INICIAL = 40;
const TEMPERATURA_FINAL = 0.35;
const CAMBIOS_POR_TEMPERATURA = 500;
const MAX_BLOQUE = 4;

/**
 * Recocido simulado. Es un generador: cada `yield` entrega el progreso y devuelve el control,
 * de modo que el Web Worker puede atender una cancelación y las pruebas pueden recorrerlo
 * en el mismo hilo sin temporizadores.
 *
 * Nunca devuelve algo peor que el cuadrante de partida (una vez aplicados fijados y ausencias).
 */
export function* optimizar(
  problema: Problema,
  partida: Cuadrante,
  opciones: Opciones,
): Generator<Progreso, void, void> {
  const { semilla, iteraciones, tanda } = opciones;
  const azar = crearAzar(semilla);
  const entero = (max: number) => (azar() * max) | 0;
  const personas = problema.personas.length;
  const dias = problema.dias.length;
  const movible = Uint8Array.from(partida, (_, celda) => Number(esMovible(problema, celda)));

  const actual = [aplicarFijos(problema, partida), construir(problema)]
    .map((cuadrante) => new Evaluador(problema, cuadrante))
    .reduce((a, b) => (b.coste < a.coste ? b : a));

  const mejor = actual.cuadrante.slice();
  let mejorCoste = actual.coste;
  let mejorDuras = actual.duras;

  // Celdas tocadas por el último movimiento, para poder deshacerlo.
  const celdas = new Int32Array(MAX_BLOQUE * 2);
  const anteriores = new Uint8Array(MAX_BLOQUE * 2);
  let tocadas = 0;

  const poner = (celda: number, turno: Turno) => {
    celdas[tocadas] = celda;
    anteriores[tocadas++] = actual.cuadrante[celda];
    actual.cambiar(celda, turno);
  };

  /** Dos personas se intercambian un bloque de días: la cobertura no cambia. */
  const intercambiar = (largo: number) => {
    const una = entero(personas);
    const otra = entero(personas);
    if (una === otra) return;
    const desde = entero(dias - largo + 1);
    for (let d = desde; d < desde + largo; d++) {
      const a = una * dias + d;
      const b = otra * dias + d;
      if (!movible[a] || !movible[b] || actual.cuadrante[a] === actual.cuadrante[b]) continue;
      const turnoA = actual.cuadrante[a] as Turno;
      poner(a, actual.cuadrante[b] as Turno);
      poner(b, turnoA);
    }
  };

  /** Una celda pasa a otro turno: es lo que cubre huecos y quita personas de más. */
  const reasignar = () => {
    const celda = entero(actual.cuadrante.length);
    if (movible[celda]) poner(celda, ((actual.cuadrante[celda] + 1 + entero(3)) % 4) as Turno);
  };

  const enfriar = Math.log(TEMPERATURA_FINAL / TEMPERATURA_INICIAL);
  let temperatura = TEMPERATURA_INICIAL;
  const progreso = (iteracion: number): Progreso => ({
    iteracion,
    iteraciones,
    cuadrante: actual.cuadrante.slice(),
    coste: actual.coste,
    mejor: mejor.slice(),
    mejorCoste,
    mejorDuras,
  });

  yield progreso(0);

  for (let i = 1; i <= iteraciones; i++) {
    if (i % CAMBIOS_POR_TEMPERATURA === 0) {
      temperatura = TEMPERATURA_INICIAL * Math.exp((enfriar * i) / iteraciones);
    }

    const antes = actual.coste;
    tocadas = 0;
    const sorteo = azar();
    if (sorteo < 0.5) intercambiar(1);
    else if (sorteo < 0.75) intercambiar(2 + entero(MAX_BLOQUE - 1));
    else reasignar();

    if (tocadas > 0) {
      const ahora = actual.coste;
      const empeora = ahora - antes;
      if (empeora > 0 && azar() >= Math.exp(-empeora / temperatura)) {
        while (tocadas > 0) {
          tocadas--;
          actual.cambiar(celdas[tocadas], anteriores[tocadas] as Turno);
        }
      } else if (empeora < 0) {
        const duras = actual.duras;
        if (duras < mejorDuras || (duras === mejorDuras && ahora < mejorCoste)) {
          mejor.set(actual.cuadrante);
          mejorCoste = ahora;
          mejorDuras = duras;
        }
      }
    }

    if (i % tanda === 0 || i === iteraciones) {
      yield progreso(i);
      // Con coste 0 no queda nada que mejorar.
      if (mejorCoste === 0) return;
    }
  }
}

/** Recorre el generador entero en el hilo actual y devuelve el último progreso. */
export function optimizarDeUnaVez(
  problema: Problema,
  partida: Cuadrante,
  opciones: Opciones,
): Progreso {
  let ultimo: Progreso | undefined;
  for (const progreso of optimizar(problema, partida, opciones)) ultimo = progreso;
  return ultimo!;
}
