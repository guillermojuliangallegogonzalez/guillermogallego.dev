import { crearAzar } from './azar';
import {
  Cuadrante,
  Dia,
  LIBRE,
  MANANA,
  NOCHE,
  Pesos,
  Persona,
  Problema,
  SIN_FIJAR,
  TARDE,
  Turno,
} from './tipos';

/** Una planta de hospital inventada. Los nombres son ficticios. */
const PERSONAS: readonly Persona[] = [
  { nombre: 'Lucía Ferrer', maxTurnos: 10, evita: [NOCHE], pideLibrar: [] },
  { nombre: 'Hugo Salas', maxTurnos: 10, evita: [], pideLibrar: [5, 6] },
  { nombre: 'Carmen Rey', maxTurnos: 10, evita: [NOCHE], pideLibrar: [] },
  { nombre: 'Iván Cuesta', maxTurnos: 10, evita: [MANANA], pideLibrar: [2] },
  { nombre: 'Nerea Pons', maxTurnos: 10, evita: [], pideLibrar: [4] },
  { nombre: 'Óscar Vidal', maxTurnos: 10, evita: [TARDE], pideLibrar: [] },
  { nombre: 'Marta Leal', maxTurnos: 7, evita: [TARDE, NOCHE], pideLibrar: [] },
  { nombre: 'Raúl Nieto', maxTurnos: 10, evita: [MANANA], pideLibrar: [] },
  { nombre: 'Elena Soto', maxTurnos: 10, evita: [], pideLibrar: [] },
  { nombre: 'Pablo Mora', maxTurnos: 10, evita: [TARDE], pideLibrar: [12, 13] },
  { nombre: 'Inés Roca', maxTurnos: 10, evita: [], pideLibrar: [9] },
  { nombre: 'Adrián Gil', maxTurnos: 10, evita: [NOCHE], pideLibrar: [] },
  { nombre: 'Sara Quintana', maxTurnos: 7, evita: [MANANA], pideLibrar: [] },
  { nombre: 'Tomás Bravo', maxTurnos: 10, evita: [], pideLibrar: [1] },
];

const PRIMER_LUNES = Date.UTC(2027, 0, 11);
const UN_DIA = 86_400_000;

const DIAS: readonly Dia[] = Array.from({ length: 14 }, (_, i) => {
  const finde = i % 7 >= 5;
  return {
    fecha: new Date(PRIMER_LUNES + i * UN_DIA).toISOString().slice(0, 10),
    finde,
    demanda: finde ? [0, 3, 2, 2] : [0, 4, 3, 2],
  };
});

/** Ausencias como [persona, primer día, último día]. */
const AUSENCIAS: readonly (readonly [number, number, number])[] = [
  [8, 3, 7],
  [13, 9, 13],
  [4, 11, 11],
];

export const PESOS_INICIALES: Pesos = { preferencias: 5, noches: 4, findes: 4, libresSueltos: 6 };
export const SEMILLA_INICIAL = 2027;

export function problemaDeEjemplo(): Problema {
  const celdas = PERSONAS.length * DIAS.length;
  const ausencias = new Uint8Array(celdas);
  for (const [persona, desde, hasta] of AUSENCIAS) {
    ausencias.fill(1, persona * DIAS.length + desde, persona * DIAS.length + hasta + 1);
  }
  return {
    personas: PERSONAS,
    dias: DIAS,
    maxSeguidos: 5,
    pesos: PESOS_INICIALES,
    ausencias,
    fijados: new Int8Array(celdas).fill(SIN_FIJAR),
  };
}

/**
 * Borrador de partida: una rotación semanal copiada tal cual, con algún cambio de última
 * hora, que no mira ausencias, peticiones ni descansos. Está mal a propósito.
 */
export function borradorDeEjemplo(): Cuadrante {
  const rotacion: readonly Turno[] = [MANANA, MANANA, TARDE, TARDE, NOCHE, LIBRE, LIBRE];
  const azar = crearAzar(7);
  return Uint8Array.from({ length: PERSONAS.length * DIAS.length }, (_, celda) => {
    const persona = Math.floor(celda / DIAS.length);
    const dia = celda % DIAS.length;
    const cambioDeUltimaHora = azar() < 0.2;
    return cambioDeUltimaHora
      ? Math.floor(azar() * 4)
      : rotacion[(dia + persona * 3) % rotacion.length];
  });
}

/** Segundo sábado con tanta gente ausente que no se puede cubrir: sirve para ver el diagnóstico. */
export function ausenciasImposibles(problema: Problema): Uint8Array {
  const ausencias = problema.ausencias.slice();
  const sabado = 12;
  for (const persona of [0, 2, 3, 5, 7, 10, 11])
    ausencias[persona * problema.dias.length + sabado] = 1;
  return ausencias;
}
