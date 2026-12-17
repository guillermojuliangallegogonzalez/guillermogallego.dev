import type { Operacion } from './crdt/operaciones';
import { compararSellos } from './crdt/sello';
import { gaviotas, velero } from './escena';
import { NOMBRE, personaDe, type Persona } from './paleta';
import type { Sesion } from './sesion';
import type { Tablero } from './tablero';

interface Escenario {
  sesion: Sesion;
  tableros: Record<Persona, Tablero>;
  contar(texto: string): void;
  iguales(): boolean;
}

/** Sitios por vuelta, para que repetir el ejemplo no dibuje siempre encima. */
const VUELTAS = [
  { gaviotas: [330, 322], velero: [400, 450], ana: [300, 196], leo: [556, 424] },
  { gaviotas: [700, 60], velero: [430, 545], ana: [556, 60], leo: [156, 14] },
  { gaviotas: [250, 372], velero: [350, 420], ana: [44, 250], leo: [560, 250] },
] as const;
let vuelta = 0;

/** Representa un corte de red de principio a fin. Al abortar la señal, se detiene donde esté. */
export async function representar({ sesion, tableros, contar, iguales }: Escenario, senal: AbortSignal): Promise<void> {
  const esperar = (ms: number) => new Promise<void>((bien, mal) => {
    if (senal.aborted) return mal(senal.reason);
    const abortar = () => { clearTimeout(reloj); mal(senal.reason); };
    const reloj = setTimeout(() => { senal.removeEventListener('abort', abortar); bien(); }, ms);
    senal.addEventListener('abort', abortar, { once: true });
  });
  const ponerseDeAcuerdo = async () => { while (!iguales()) await esperar(100); };
  const dibujar = async (persona: Persona, trazos: number[][]) => {
    for (const puntos of trazos) {
      await tableros[persona].trazarSolo(puntos, esperar);
      await esperar(140);
    }
  };
  const sitios = VUELTAS[vuelta++ % VUELTAS.length]!;
  const [aves, barco] = [sitios.gaviotas, sitios.velero];

  sesion.restablecer('ana');
  sesion.restablecer('leo');
  await ponerseDeAcuerdo();
  const ana = sesion.replica('ana');
  const nota = ana.documento.visibles().find((o) => o.forma === 'nota')?.id
    ?? ana.crearNota([156, 14], '¿Salimos el sábado?', 'cobre');
  await ponerseDeAcuerdo();

  contar('Ana y Leo comparten pizarra. Ahora se quedan los dos sin conexión.');
  await esperar(1300);
  sesion.cortar('ana');
  sesion.cortar('leo');
  await esperar(900);

  contar('Cada uno sigue dibujando en la suya. El otro todavía no ve nada.');
  await Promise.all([dibujar('ana', gaviotas(aves[0], aves[1])), dibujar('leo', velero(barco[0], barco[1]))]);
  await esperar(400);

  contar('Además, los dos mueven la misma nota a sitios distintos.');
  const [deAna, deLeo] = await Promise.all([
    tableros.ana.moverSolo(nota, [...sitios.ana], esperar),
    tableros.leo.moverSolo(nota, [...sitios.leo], esperar),
  ]);
  await esperar(1500);

  contar('Vuelve la conexión y cada uno recibe lo que le falta.');
  sesion.restablecer('ana');
  sesion.restablecer('leo');
  await ponerseDeAcuerdo();
  await esperar(2200);
  contar(`Las dos pizarras son iguales. ${explicarNota(deAna, deLeo)}`);
}

/** Cuenta quién se ha quedado la nota leyendo los sellos de verdad, no un guion. */
function explicarNota(deAna: Operacion | null, deLeo: Operacion | null): string {
  if (!deAna || !deLeo) return 'No se ha perdido ningún dibujo.';
  const [gana, pierde] = compararSellos(deAna, deLeo) > 0 ? [deAna, deLeo] : [deLeo, deAna];
  const ganador = NOMBRE[personaDe(gana.replica)];
  return gana.reloj === pierde.reloj
    ? `La nota queda donde la puso ${ganador}: los dos cambios llevan el sello ${gana.reloj} y desempata el nombre.`
    : `La nota queda donde la puso ${ganador}: su cambio lleva el sello ${gana.reloj} y el otro, el ${pierde.reloj}.`;
}
