import { coberturaDelDia, costePreferencia } from './coste';
import {
  Cuadrante,
  LIBRE,
  MANANA,
  NOCHE,
  Problema,
  respetaDescanso,
  SIN_FIJAR,
  TARDE,
  Turno,
  TurnoTrabajado,
} from './tipos';

/** Celdas que el motor puede tocar: ni fijadas a mano ni en una ausencia. */
export function esMovible(problema: Problema, celda: number): boolean {
  return problema.fijados[celda] === SIN_FIJAR && problema.ausencias[celda] === 0;
}

/** Copia del cuadrante con los turnos fijados en su sitio y las ausencias vacías. */
export function aplicarFijos(problema: Problema, cuadrante: Cuadrante): Cuadrante {
  return cuadrante.map((turno, celda) => {
    if (problema.fijados[celda] !== SIN_FIJAR) return problema.fijados[celda];
    return problema.ausencias[celda] ? LIBRE : turno;
  });
}

/** La noche va primero porque es el turno que más condiciona el día siguiente. */
const ORDEN: readonly TurnoTrabajado[] = [NOCHE, TARDE, MANANA];

/**
 * Construcción voraz: recorre los días y cubre cada puesto con la persona disponible que
 * lleva menos turnos. No vuelve atrás, así que puede dejar huecos que arregla la búsqueda local.
 */
export function construir(problema: Problema): Cuadrante {
  const { personas, dias, maxSeguidos } = problema;
  const n = dias.length;
  const cuadrante = aplicarFijos(problema, new Uint8Array(personas.length * n));
  const turnosDe = personas.map(
    (_, p) => cuadrante.subarray(p * n, (p + 1) * n).filter((t) => t !== LIBRE).length,
  );

  const puede = (persona: number, dia: number, turno: TurnoTrabajado): boolean => {
    const celda = persona * n + dia;
    if (cuadrante[celda] !== LIBRE || !esMovible(problema, celda)) return false;
    if (turnosDe[persona] >= personas[persona].maxTurnos) return false;
    const ayer = (dia > 0 ? cuadrante[celda - 1] : LIBRE) as Turno;
    const siguiente = (dia < n - 1 ? cuadrante[celda + 1] : LIBRE) as Turno;
    if (!respetaDescanso(ayer, turno) || !respetaDescanso(turno, siguiente)) return false;
    let racha = 1;
    while (racha <= dia && cuadrante[celda - racha] !== LIBRE) racha++;
    return racha <= maxSeguidos;
  };

  for (let dia = 0; dia < n; dia++) {
    const recuento = coberturaDelDia(problema, cuadrante, dia);
    for (const turno of ORDEN) {
      for (let faltan = dias[dia].demanda[turno] - recuento[turno]; faltan > 0; faltan--) {
        let elegida = -1;
        let mejorNota = Infinity;
        for (let p = 0; p < personas.length; p++) {
          if (!puede(p, dia, turno)) continue;
          const nota =
            turnosDe[p] / personas[p].maxTurnos + costePreferencia(problema, p, dia, turno) / 10;
          if (nota < mejorNota) {
            mejorNota = nota;
            elegida = p;
          }
        }
        if (elegida < 0) break;
        cuadrante[elegida * n + dia] = turno;
        turnosDe[elegida]++;
      }
    }
  }
  return cuadrante;
}
