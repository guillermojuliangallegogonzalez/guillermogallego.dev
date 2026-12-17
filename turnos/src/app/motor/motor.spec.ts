import { crearAzar } from './azar';
import { construir, esMovible } from './construir';
import { costeTotal } from './coste';
import { ausenciasImposibles, borradorDeEjemplo, problemaDeEjemplo } from './ejemplo';
import { Evaluador } from './evaluador';
import { explicarImposibilidad, explicarIncumplimiento, explicarMotivos } from './explicar';
import { optimizar, optimizarDeUnaVez } from './optimizar';
import { revisar } from './revisar';
import { LIBRE, MANANA, NOCHE, Problema, respetaDescanso, TARDE, Turno } from './tipos';
import { buscarImposibles, capacidad, motivosDelHueco } from './viabilidad';

const OPCIONES = { semilla: 1, iteraciones: 400_000, tanda: 50_000 };
const DIAS = 14;
const celda = (persona: number, dia: number) => persona * DIAS + dia;

describe('descanso entre turnos', () => {
  it('sale de los horarios: solo chocan tarde-mañana, noche-mañana y noche-tarde', () => {
    const turnos: Turno[] = [LIBRE, MANANA, TARDE, NOCHE];
    const prohibidos = turnos.flatMap((a) =>
      turnos.filter((b) => !respetaDescanso(a, b)).map((b) => [a, b]),
    );
    expect(prohibidos).toEqual([
      [TARDE, MANANA],
      [NOCHE, MANANA],
      [NOCHE, TARDE],
    ]);
  });
});

describe('evaluación incremental', () => {
  it.each([1, 2, 3, 4, 5])(
    'coincide con la revisión completa tras 4.000 cambios al azar (semilla %i)',
    (semilla) => {
      const problema = problemaDeEjemplo();
      const azar = crearAzar(semilla);
      const evaluador = new Evaluador(problema, borradorDeEjemplo());

      for (let i = 0; i < 4000; i++) {
        evaluador.cambiar(
          Math.floor(azar() * evaluador.cuadrante.length),
          Math.floor(azar() * 4) as Turno,
        );
        const completa = revisar(problema, evaluador.cuadrante).desglose;
        expect(evaluador.desglose).toEqual(completa);
        expect(evaluador.coste).toBe(costeTotal(completa, problema.pesos));
      }
    },
  );

  it('vuelve al mismo punto al deshacer una cadena de cambios', () => {
    const problema = problemaDeEjemplo();
    const evaluador = new Evaluador(problema, borradorDeEjemplo());
    const desglose = { ...evaluador.desglose };
    const azar = crearAzar(9);
    const hechos: [number, Turno][] = [];
    for (let i = 0; i < 300; i++) {
      const donde = Math.floor(azar() * evaluador.cuadrante.length);
      hechos.push([donde, evaluador.cuadrante[donde] as Turno]);
      evaluador.cambiar(donde, Math.floor(azar() * 4) as Turno);
    }
    for (const [donde, turno] of hechos.reverse()) evaluador.cambiar(donde, turno);
    expect(evaluador.cuadrante).toEqual(borradorDeEjemplo());
    expect(evaluador.desglose).toEqual(desglose);
  });
});

describe('revisión completa', () => {
  const vacio = (): Problema => ({
    ...problemaDeEjemplo(),
    ausencias: new Uint8Array(14 * DIAS),
    dias: problemaDeEjemplo().dias.map((dia) => ({ ...dia, demanda: [0, 0, 0, 0] as const })),
  });

  it('detecta cada regla dura en un caso hecho a mano', () => {
    const problema = vacio();
    problema.ausencias[celda(2, 4)] = 1;
    const cuadrante = new Uint8Array(14 * DIAS);
    cuadrante.set([NOCHE, MANANA], celda(0, 0));
    cuadrante.fill(MANANA, celda(1, 0), celda(1, 7));
    cuadrante[celda(2, 4)] = TARDE;
    expect(revisar(problema, cuadrante).incumplimientos).toEqual([
      { regla: 'descanso', persona: 0, dia: 0, hoy: NOCHE, manana: MANANA },
      { regla: 'seguidos', persona: 1, dia: 0, cuantos: 7 },
      { regla: 'ausencia', persona: 2, dia: 4, turno: TARDE },
    ]);
  });

  it('cuenta un libre suelto entre dos días trabajados, pero no una ausencia', () => {
    const problema = vacio();
    problema.ausencias[celda(1, 1)] = 1;
    const cuadrante = new Uint8Array(14 * DIAS);
    cuadrante.set([MANANA, LIBRE, MANANA], celda(0, 0));
    cuadrante.set([MANANA, LIBRE, MANANA], celda(1, 0));
    expect(revisar(problema, cuadrante).desglose.libresSueltos).toBe(1);
  });

  it('redacta los incumplimientos con nombre, día y horas', () => {
    const problema = problemaDeEjemplo();
    expect(
      explicarIncumplimiento(problema, {
        regla: 'descanso',
        persona: 0,
        dia: 1,
        hoy: TARDE,
        manana: MANANA,
      }),
    ).toBe(
      'Lucía Ferrer descansa 10 horas entre la tarde del martes 12 y la mañana del miércoles 13. El mínimo son 12.',
    );
    expect(
      explicarIncumplimiento(problema, {
        regla: 'cobertura',
        dia: 5,
        turno: NOCHE,
        hay: 1,
        hacenFalta: 2,
      }),
    ).toBe('La noche del sábado 16 tiene 1 persona y hacen falta 2.');
  });
});

describe('optimización', () => {
  it('el borrador de ejemplo empieza con incumplimientos', () => {
    expect(
      revisar(problemaDeEjemplo(), borradorDeEjemplo()).incumplimientos.length,
    ).toBeGreaterThan(10);
  });

  it.each([1, 2, 3, 7, 42, 2027, 99_999])(
    'cumple todas las reglas duras del ejemplo (semilla %i)',
    (semilla) => {
      const problema = problemaDeEjemplo();
      const { mejor, mejorCoste } = optimizarDeUnaVez(problema, borradorDeEjemplo(), {
        ...OPCIONES,
        semilla,
      });
      const { incumplimientos, desglose } = revisar(problema, mejor);
      expect(incumplimientos).toEqual([]);
      expect(costeTotal(desglose, problema.pesos)).toBe(mejorCoste);
    },
  );

  it('con la misma semilla da el mismo cuadrante', () => {
    const una = optimizarDeUnaVez(problemaDeEjemplo(), borradorDeEjemplo(), OPCIONES);
    const otra = optimizarDeUnaVez(problemaDeEjemplo(), borradorDeEjemplo(), OPCIONES);
    expect(otra).toEqual(una);
  });

  it('respeta los turnos fijados y las ausencias', () => {
    const problema = problemaDeEjemplo();
    const fijados: [number, Turno][] = [
      [celda(0, 0), NOCHE],
      [celda(6, 3), TARDE],
      [celda(9, 9), LIBRE],
      [celda(1, 5), MANANA],
    ];
    for (const [donde, turno] of fijados) problema.fijados[donde] = turno;

    for (const semilla of [1, 2, 3]) {
      const { mejor } = optimizarDeUnaVez(problema, borradorDeEjemplo(), { ...OPCIONES, semilla });
      for (const [donde, turno] of fijados) expect(mejor[donde]).toBe(turno);
      problema.ausencias.forEach((ausente, donde) => {
        if (ausente) expect(mejor[donde]).toBe(LIBRE);
      });
      expect(revisar(problema, mejor).incumplimientos).toEqual([]);
    }
  });

  it('nunca empeora un cuadrante ya bueno', () => {
    const problema = problemaDeEjemplo();
    const bueno = optimizarDeUnaVez(problema, borradorDeEjemplo(), OPCIONES);
    const repetido = optimizarDeUnaVez(problema, bueno.mejor, {
      semilla: 5,
      iteraciones: 2000,
      tanda: 1000,
    });
    expect(repetido.mejorCoste).toBeLessThanOrEqual(bueno.mejorCoste);
  });

  it('el mejor coste solo baja y se puede abandonar a mitad', () => {
    const costes: number[] = [];
    for (const progreso of optimizar(problemaDeEjemplo(), borradorDeEjemplo(), OPCIONES)) {
      costes.push(progreso.mejorCoste);
      if (costes.length === 5) break;
    }
    expect(costes).toHaveLength(5);
    expect(costes).toEqual([...costes].sort((a, b) => b - a));
  });

  it('subir el peso de las peticiones hace que se atiendan mejor o igual', () => {
    const conPeso = (preferencias: number) => {
      const problema = {
        ...problemaDeEjemplo(),
        pesos: { preferencias, noches: 4, findes: 4, libresSueltos: 6 },
      };
      return revisar(problema, optimizarDeUnaVez(problema, borradorDeEjemplo(), OPCIONES).mejor)
        .desglose.preferencias;
    };
    expect(conPeso(10)).toBeLessThan(conPeso(0));
  });

  it('la construcción inicial no toca celdas fijadas ni ausentes', () => {
    const problema = problemaDeEjemplo();
    problema.fijados[celda(3, 3)] = NOCHE;
    const cuadrante = construir(problema);
    cuadrante.forEach((turno, donde) => {
      if (!esMovible(problema, donde)) expect(turno).toBe(donde === celda(3, 3) ? NOCHE : LIBRE);
    });
  });
});

describe('casos sin solución', () => {
  it('no encuentra nada imposible en el ejemplo', () => {
    expect(buscarImposibles(problemaDeEjemplo())).toEqual([]);
  });

  it('dice qué día falla, cuántas personas faltan y quién está ausente', () => {
    const base = problemaDeEjemplo();
    const problema = { ...base, ausencias: ausenciasImposibles(base) };
    const imposibles = buscarImposibles(problema);
    expect(imposibles).toHaveLength(1);
    expect(imposibles[0]).toMatchObject({
      tipo: 'dia',
      dia: 12,
      turnos: [MANANA, TARDE, NOCHE],
      hacenFalta: 7,
      pueden: 6,
    });
    expect(explicarImposibilidad(problema, imposibles[0])).toMatch(
      /^El sábado 23 hacen falta 7 para mañana, tarde y noche y solo pueden 6: 8 están ausentes/,
    );

    const { mejor, mejorDuras } = optimizarDeUnaVez(problema, borradorDeEjemplo(), OPCIONES);
    expect(mejorDuras).toBe(1);
    expect(revisar(problema, mejor).incumplimientos).toMatchObject([
      { regla: 'cobertura', dia: 12 },
    ]);
  });

  it('señala solo el turno concreto cuando el problema está en él', () => {
    const problema = problemaDeEjemplo();
    for (let p = 0; p < 13; p++) problema.fijados[celda(p, 0)] = p < 9 ? MANANA : TARDE;
    expect(buscarImposibles(problema)).toMatchObject([
      { tipo: 'dia', dia: 0, turnos: [NOCHE], hacenFalta: 2, pueden: 1 },
    ]);
  });

  it('detecta turnos fijados que se contradicen entre sí', () => {
    const problema = problemaDeEjemplo();
    problema.fijados[celda(1, 2)] = NOCHE;
    problema.fijados[celda(1, 3)] = MANANA;
    expect(buscarImposibles(problema)).toMatchObject([
      { tipo: 'fijados', incumplimiento: { regla: 'descanso', persona: 1, dia: 2 } },
    ]);
  });

  it('detecta que no hay turnos suficientes en toda la quincena', () => {
    const base = problemaDeEjemplo();
    const problema = {
      ...base,
      personas: base.personas.map((persona) => ({ ...persona, maxTurnos: 8 })),
    };
    expect(buscarImposibles(problema)).toMatchObject([
      { tipo: 'periodo', hacenFalta: 118, caben: 112 },
    ]);
  });

  it('la capacidad descuenta el descanso obligatorio tras la racha máxima', () => {
    const base = problemaDeEjemplo();
    const problema = {
      ...base,
      personas: base.personas.map((persona) => ({ ...persona, maxTurnos: 14 })),
    };
    expect(capacidad(problema, 0)).toBe(12); // 14 días con un libre cada 5 trabajados
    expect(capacidad(problema, 8)).toBe(8); // ausente del día 3 al 7: tramos de 3 y 6 días
  });

  it('explica un hueco persona a persona', () => {
    const problema = problemaDeEjemplo();
    const cuadrante = new Uint8Array(14 * DIAS);
    cuadrante[celda(0, 2)] = NOCHE;
    cuadrante[celda(1, 3)] = TARDE;
    const motivos = motivosDelHueco(problema, cuadrante, 3, MANANA);
    expect(motivos[0].motivo).toBe('descanso');
    expect(motivos[1].motivo).toBe('otro-turno');
    expect(motivos[8].motivo).toBe('ausente');
    expect(motivos[2].motivo).toBe('disponible');
    expect(explicarMotivos(problema, motivos)).toContain('Elena está ausente.');
  });
});
