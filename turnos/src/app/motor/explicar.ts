import { Incumplimiento } from './revisar';
import {
  DESCANSO_MINIMO,
  horasDeDescanso,
  LIBRE,
  MANANA,
  NOCHE,
  Problema,
  TARDE,
  Turno,
} from './tipos';
import { Imposibilidad, Motivo } from './viabilidad';

/** Convierte los datos del motor en frases. No decide nada: solo redacta. */

export const NOMBRE_TURNO: Record<Turno, string> = {
  [LIBRE]: 'libre',
  [MANANA]: 'mañana',
  [TARDE]: 'tarde',
  [NOCHE]: 'noche',
};

const formatoDia = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});
const formatoLista = new Intl.ListFormat('es-ES', { type: 'conjunction' });

/** «martes 12». El Intl español pone una coma que aquí estorba. */
export function nombreDia(problema: Problema, dia: number): string {
  return formatoDia.format(new Date(problema.dias[dia].fecha)).replace(',', '');
}

export function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

export function explicarIncumplimiento(problema: Problema, i: Incumplimiento): string {
  switch (i.regla) {
    case 'cobertura':
      return `La ${NOMBRE_TURNO[i.turno]} del ${nombreDia(problema, i.dia)} tiene ${plural(i.hay, 'persona', 'personas')} y hacen falta ${i.hacenFalta}.`;
    case 'descanso': {
      const horas = horasDeDescanso(i.hoy, i.manana);
      return `${nombre(problema, i.persona)} descansa ${plural(horas, 'hora', 'horas')} entre la ${NOMBRE_TURNO[i.hoy]} del ${nombreDia(problema, i.dia)} y la ${NOMBRE_TURNO[i.manana]} del ${nombreDia(problema, i.dia + 1)}. El mínimo son ${DESCANSO_MINIMO}.`;
    }
    case 'seguidos':
      return `${nombre(problema, i.persona)} trabaja ${i.cuantos} días seguidos desde el ${nombreDia(problema, i.dia)}. El máximo son ${problema.maxSeguidos}.`;
    case 'maximo':
      return `${nombre(problema, i.persona)} suma ${i.turnos} turnos y su máximo es ${problema.personas[i.persona].maxTurnos}.`;
    case 'ausencia':
      return `${nombre(problema, i.persona)} está ausente el ${nombreDia(problema, i.dia)} y tiene turno de ${NOMBRE_TURNO[i.turno]}.`;
  }
}

export function explicarImposibilidad(problema: Problema, i: Imposibilidad): string {
  switch (i.tipo) {
    case 'dia': {
      const turnos = formatoLista.format(i.turnos.map((t) => NOMBRE_TURNO[t]));
      const causas = [
        i.ausentes.length
          ? `${plural(i.ausentes.length, 'está ausente', 'están ausentes')} (${nombres(problema, i.ausentes)})`
          : '',
        i.bloqueadas.length
          ? `${i.bloqueadas.length} no ${i.bloqueadas.length === 1 ? 'puede' : 'pueden'} por turnos fijados (${nombres(problema, i.bloqueadas)})`
          : '',
      ].filter(Boolean);
      return `El ${nombreDia(problema, i.dia)} hacen falta ${i.hacenFalta} para ${turnos} y solo ${i.pueden === 1 ? 'puede' : 'pueden'} ${i.pueden}: ${causas.join('; ')}.`;
    }
    case 'periodo':
      return `En la quincena hay que cubrir ${i.hacenFalta} turnos y, con los máximos y ausencias actuales, el equipo solo puede hacer ${i.caben}.`;
    case 'fijados':
      return `Los turnos fijados ya se contradicen. ${explicarIncumplimiento(problema, i.incumplimiento)}`;
  }
}

const TEXTO_MOTIVO: Record<Motivo, readonly [uno: string, varios: string]> = {
  disponible: ['podría hacerlo', 'podrían hacerlo'],
  'otro-turno': ['ya trabaja ese día en otro turno', 'ya trabajan ese día en otro turno'],
  descanso: ['no descansaría lo suficiente', 'no descansarían lo suficiente'],
  racha: ['pasaría del máximo de días seguidos', 'pasarían del máximo de días seguidos'],
  maximo: ['ya ha llegado a su máximo de turnos', 'ya han llegado a su máximo de turnos'],
  ausente: ['está ausente', 'están ausentes'],
  fijada: ['tiene ese día fijado a mano', 'tienen ese día fijado a mano'],
};

export function explicarMotivos(
  problema: Problema,
  motivos: readonly { persona: number; motivo: Motivo }[],
): string[] {
  return (Object.keys(TEXTO_MOTIVO) as Motivo[]).flatMap((motivo) => {
    const quienes = motivos.filter((m) => m.motivo === motivo).map((m) => m.persona);
    if (quienes.length === 0) return [];
    return [`${nombres(problema, quienes)} ${TEXTO_MOTIVO[motivo][quienes.length === 1 ? 0 : 1]}.`];
  });
}

function nombre(problema: Problema, persona: number): string {
  return problema.personas[persona].nombre;
}

/** Lista con solo el nombre de pila, que en este equipo no se repite. */
function nombres(problema: Problema, personas: readonly number[]): string {
  return formatoLista.format(personas.map((p) => nombre(problema, p).split(' ')[0]));
}
