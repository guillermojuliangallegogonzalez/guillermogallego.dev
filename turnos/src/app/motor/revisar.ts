import { coberturaDelDia, costePreferencia, cuadradosMinimos, desgloseVacio } from './coste';
import {
  Cuadrante,
  Desglose,
  LIBRE,
  NOCHE,
  Problema,
  respetaDescanso,
  Turno,
  TURNOS_TRABAJADOS,
  TurnoTrabajado,
} from './tipos';

/** Un incumplimiento concreto de una regla dura, con lo necesario para señalarlo y explicarlo. */
export type Incumplimiento =
  | {
      readonly regla: 'cobertura';
      readonly dia: number;
      readonly turno: TurnoTrabajado;
      readonly hay: number;
      readonly hacenFalta: number;
    }
  | {
      readonly regla: 'descanso';
      readonly persona: number;
      readonly dia: number;
      readonly hoy: TurnoTrabajado;
      readonly manana: TurnoTrabajado;
    }
  | {
      readonly regla: 'seguidos';
      readonly persona: number;
      readonly dia: number;
      readonly cuantos: number;
    }
  | { readonly regla: 'maximo'; readonly persona: number; readonly turnos: number }
  | {
      readonly regla: 'ausencia';
      readonly persona: number;
      readonly dia: number;
      readonly turno: TurnoTrabajado;
    };

export interface ResumenPersona {
  readonly turnos: number;
  readonly noches: number;
  readonly findes: number;
  readonly libresSueltos: number;
  readonly evitados: number;
  readonly pedidosSinAtender: number;
}

export interface Revision {
  readonly incumplimientos: readonly Incumplimiento[];
  readonly desglose: Desglose;
  readonly porPersona: readonly ResumenPersona[];
}

/**
 * Revisa el cuadrante entero desde cero. Es la versión lenta y fácil de leer:
 * la usa la interfaz para explicar y las pruebas para vigilar al Evaluador.
 */
export function revisar(problema: Problema, cuadrante: Cuadrante): Revision {
  const { personas, dias, maxSeguidos, ausencias } = problema;
  const incumplimientos: Incumplimiento[] = [];
  const desglose = desgloseVacio();

  dias.forEach(({ demanda }, dia) => {
    const recuento = coberturaDelDia(problema, cuadrante, dia);
    for (const turno of TURNOS_TRABAJADOS) {
      const hay = recuento[turno];
      const hacenFalta = demanda[turno];
      desglose.sobran += Math.max(0, hay - hacenFalta);
      if (hay < hacenFalta) {
        desglose.faltan += hacenFalta - hay;
        incumplimientos.push({ regla: 'cobertura', dia, turno, hay, hacenFalta });
      }
    }
  });

  const porPersona = personas.map((datos, persona) => {
    const fila = Array.from(
      cuadrante.subarray(persona * dias.length, (persona + 1) * dias.length),
    ) as Turno[];
    let racha = 0;
    let libresSueltos = 0;

    fila.forEach((turno, dia) => {
      const ausente = ausencias[persona * dias.length + dia] === 1;
      const ayer = fila[dia - 1] ?? LIBRE;
      const siguiente = fila[dia + 1] ?? LIBRE;
      desglose.preferencias += costePreferencia(problema, persona, dia, turno);

      if (turno === LIBRE) {
        racha = 0;
        if (ayer !== LIBRE && siguiente !== LIBRE && !ausente) libresSueltos++;
        return;
      }

      racha++;
      if (ausente) {
        desglose.ausentes++;
        incumplimientos.push({ regla: 'ausencia', persona, dia, turno });
      }
      if (siguiente !== LIBRE && !respetaDescanso(turno, siguiente)) {
        desglose.descanso++;
        incumplimientos.push({ regla: 'descanso', persona, dia, hoy: turno, manana: siguiente });
      }
      if (siguiente === LIBRE && racha > maxSeguidos) {
        desglose.seguidos += racha - maxSeguidos;
        incumplimientos.push({ regla: 'seguidos', persona, dia: dia - racha + 1, cuantos: racha });
      }
    });

    const turnos = fila.filter((t) => t !== LIBRE).length;
    if (turnos > datos.maxTurnos) {
      desglose.exceso += turnos - datos.maxTurnos;
      incumplimientos.push({ regla: 'maximo', persona, turnos });
    }
    desglose.libresSueltos += libresSueltos;

    return {
      turnos,
      noches: fila.filter((t) => t === NOCHE).length,
      findes: fila.filter((t, dia) => t !== LIBRE && dias[dia].finde).length,
      libresSueltos,
      evitados: fila.filter((t) => t !== LIBRE && datos.evita.includes(t)).length,
      pedidosSinAtender: datos.pideLibrar.filter((dia) => fila[dia] !== LIBRE).length,
    };
  });

  desglose.noches = desigualdad(porPersona.map((p) => p.noches));
  desglose.findes = desigualdad(porPersona.map((p) => p.findes));
  return { incumplimientos, desglose, porPersona };
}

function desigualdad(reparto: readonly number[]): number {
  const total = reparto.reduce((suma, n) => suma + n, 0);
  const cuadrados = reparto.reduce((suma, n) => suma + n * n, 0);
  return cuadrados - cuadradosMinimos(total, reparto.length);
}

/** Celdas a las que señala un incumplimiento. Los de cobertura y máximo no son de una celda concreta. */
export function celdasDe(incumplimiento: Incumplimiento, dias: number): number[] {
  if (incumplimiento.regla === 'cobertura' || incumplimiento.regla === 'maximo') return [];
  const fila = incumplimiento.persona * dias;
  switch (incumplimiento.regla) {
    case 'ausencia':
      return [fila + incumplimiento.dia];
    case 'descanso':
      return [fila + incumplimiento.dia, fila + incumplimiento.dia + 1];
    case 'seguidos':
      return Array.from(
        { length: incumplimiento.cuantos },
        (_, i) => fila + incumplimiento.dia + i,
      );
  }
}
