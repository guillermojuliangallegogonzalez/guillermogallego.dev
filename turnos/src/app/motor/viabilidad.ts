import { revisar, Incumplimiento } from './revisar';
import {
  Cuadrante,
  LIBRE,
  Problema,
  respetaDescanso,
  SIN_FIJAR,
  Turno,
  TURNOS_TRABAJADOS,
  TurnoTrabajado,
} from './tipos';

/** Una razón por la que no existe ninguna solución, pruebe lo que pruebe el motor. */
export type Imposibilidad =
  | {
      readonly tipo: 'dia';
      readonly dia: number;
      readonly turnos: readonly TurnoTrabajado[];
      readonly hacenFalta: number;
      readonly pueden: number;
      readonly ausentes: readonly number[];
      /** Personas presentes que no pueden por un turno fijado ese día o el de al lado. */
      readonly bloqueadas: readonly number[];
    }
  | { readonly tipo: 'periodo'; readonly hacenFalta: number; readonly caben: number }
  | { readonly tipo: 'fijados'; readonly incumplimiento: Incumplimiento };

/** Grupos de turnos, de menor a mayor: {M}, {T}, {N}, {M,T}, {M,N}, {T,N}, {M,T,N}. */
const GRUPOS: readonly (readonly TurnoTrabajado[])[] = Array.from({ length: 7 }, (_, i) =>
  TURNOS_TRABAJADOS.filter((_, bit) => (i + 1) & (1 << bit)),
).sort((a, b) => a.length - b.length);

/**
 * Busca pruebas de que el problema no tiene solución.
 *
 * Para cada día aplica el teorema de Hall: si para algún grupo de turnos hay menos personas
 * capaces que puestos, no se puede cubrir. Son condiciones necesarias; que no salte ninguna
 * no garantiza que exista solución, porque los días también se condicionan entre sí.
 */
export function buscarImposibles(problema: Problema): Imposibilidad[] {
  return [
    ...fijadosContradictorios(problema),
    ...diasImposibles(problema),
    ...periodoImposible(problema),
  ];
}

/** Lo que ya incumplen los turnos fijados por sí solos no lo puede arreglar nadie. */
function fijadosContradictorios(problema: Problema): Imposibilidad[] {
  const soloFijados: Cuadrante = Uint8Array.from(problema.fijados, (turno) =>
    turno === SIN_FIJAR ? LIBRE : turno,
  );
  return revisar(problema, soloFijados)
    .incumplimientos.filter((i) => i.regla !== 'cobertura')
    .map((incumplimiento) => ({ tipo: 'fijados', incumplimiento }));
}

function diasImposibles(problema: Problema): Imposibilidad[] {
  const personas = problema.personas.map((_, p) => p);
  const n = problema.dias.length;

  return problema.dias.flatMap(({ demanda }, dia) => {
    const encontrados: Extract<Imposibilidad, { tipo: 'dia' }>[] = [];
    for (const turnos of GRUPOS) {
      // Si ya falla {N}, no aporta nada decir que también falla {T,N}.
      if (encontrados.some((previo) => previo.turnos.every((t) => turnos.includes(t)))) continue;
      const hacenFalta = turnos.reduce<number>((suma, t) => suma + demanda[t], 0);
      const puede = (p: number) => turnos.some((t) => puedeHacer(problema, p, dia, t));
      const pueden = personas.filter(puede).length;
      if (pueden >= hacenFalta) continue;
      const noPueden = personas.filter((p) => !puede(p));
      const estaAusente = (p: number) => problema.ausencias[p * n + dia] === 1;
      encontrados.push({
        tipo: 'dia',
        dia,
        turnos,
        hacenFalta,
        pueden,
        ausentes: noPueden.filter(estaAusente),
        bloqueadas: noPueden.filter((p) => !estaAusente(p)),
      });
    }
    return encontrados;
  });
}

/** ¿Podría esa persona hacer ese turno mirando solo ausencias y turnos fijados? */
function puedeHacer(
  problema: Problema,
  persona: number,
  dia: number,
  turno: TurnoTrabajado,
): boolean {
  const n = problema.dias.length;
  const celda = persona * n + dia;
  const fijado = problema.fijados[celda];
  if (fijado !== SIN_FIJAR) return fijado === turno;
  if (problema.ausencias[celda]) return false;
  const vecino = (d: number) =>
    (d < 0 || d >= n ? LIBRE : Math.max(LIBRE, problema.fijados[persona * n + d])) as Turno;
  return respetaDescanso(vecino(dia - 1), turno) && respetaDescanso(turno, vecino(dia + 1));
}

function periodoImposible(problema: Problema): Imposibilidad[] {
  const hacenFalta = problema.dias.reduce(
    (suma, dia) => suma + dia.demanda[1] + dia.demanda[2] + dia.demanda[3],
    0,
  );
  const caben = problema.personas.reduce((suma, _, p) => suma + capacidad(problema, p), 0);
  return caben < hacenFalta ? [{ tipo: 'periodo', hacenFalta, caben }] : [];
}

/** Turnos que caben a una persona contando su máximo, sus ausencias y el descanso tras la racha máxima. */
export function capacidad(problema: Problema, persona: number): number {
  const n = problema.dias.length;
  let dias = 0;
  let tramo = 0;
  const cerrarTramo = () => {
    dias += tramo - Math.floor(tramo / (problema.maxSeguidos + 1));
    tramo = 0;
  };
  for (let celda = persona * n; celda < (persona + 1) * n; celda++) {
    if (problema.ausencias[celda] || problema.fijados[celda] === LIBRE) cerrarTramo();
    else tramo++;
  }
  cerrarTramo();
  return Math.min(dias, problema.personas[persona].maxTurnos);
}

export type Motivo =
  'ausente' | 'fijada' | 'otro-turno' | 'descanso' | 'racha' | 'maximo' | 'disponible';

/** Para un puesto sin cubrir, por qué no lo hace cada una de las personas que no están en él. */
export function motivosDelHueco(
  problema: Problema,
  cuadrante: Cuadrante,
  dia: number,
  turno: TurnoTrabajado,
): { persona: number; motivo: Motivo }[] {
  const n = problema.dias.length;
  return problema.personas.flatMap((datos, persona) => {
    const fila = cuadrante.subarray(persona * n, (persona + 1) * n);
    if (fila[dia] === turno) return [];

    const motivo = (): Motivo => {
      if (problema.ausencias[persona * n + dia]) return 'ausente';
      if (problema.fijados[persona * n + dia] !== SIN_FIJAR) return 'fijada';
      if (fila[dia] !== LIBRE) return 'otro-turno';
      const ayer = (fila[dia - 1] ?? LIBRE) as Turno;
      const siguiente = (fila[dia + 1] ?? LIBRE) as Turno;
      if (!respetaDescanso(ayer, turno) || !respetaDescanso(turno, siguiente)) return 'descanso';
      let desde = dia;
      while (desde > 0 && fila[desde - 1] !== LIBRE) desde--;
      let hasta = dia;
      while (hasta < n - 1 && fila[hasta + 1] !== LIBRE) hasta++;
      if (hasta - desde + 1 > problema.maxSeguidos) return 'racha';
      if (fila.filter((t) => t !== LIBRE).length >= datos.maxTurnos) return 'maximo';
      return 'disponible';
    };
    return [{ persona, motivo: motivo() }];
  });
}
