import { Cuadrante, Desglose, LIBRE, Pesos, Problema, Turno } from './tipos';

/**
 * Una regla dura pesa tanto que ninguna mejora de las blandas la compensa en la práctica.
 * El motor, además, compara primero las duras al guardar la mejor solución.
 */
export const PESO_DURA = 1000;

/** Coste de que sobre una persona en un turno. No se ajusta desde la interfaz. */
export const PESO_SOBRA = 6;

/** Cuánto cuenta cada petición personal que no se atiende. */
export const PENALIZA_EVITADO = 1;
export const PENALIZA_PEDIDO = 3;

export function desgloseVacio(): Desglose {
  return {
    faltan: 0,
    descanso: 0,
    seguidos: 0,
    exceso: 0,
    ausentes: 0,
    sobran: 0,
    preferencias: 0,
    noches: 0,
    findes: 0,
    libresSueltos: 0,
  };
}

export function totalDuras(d: Desglose): number {
  return d.faltan + d.descanso + d.seguidos + d.exceso + d.ausentes;
}

export function costeBlandas(d: Desglose, pesos: Pesos): number {
  return (
    PESO_SOBRA * d.sobran +
    pesos.preferencias * d.preferencias +
    pesos.noches * d.noches +
    pesos.findes * d.findes +
    pesos.libresSueltos * d.libresSueltos
  );
}

export function costeTotal(d: Desglose, pesos: Pesos): number {
  return PESO_DURA * totalDuras(d) + costeBlandas(d, pesos);
}

/**
 * Menor suma de cuadrados posible al repartir `total` turnos entre `personas`.
 * Se resta para que un reparto perfecto cueste 0.
 */
export function cuadradosMinimos(total: number, personas: number): number {
  const base = Math.floor(total / personas);
  const resto = total % personas;
  return personas * base * base + resto * (2 * base + 1);
}

/** Penalización por poner ese turno a esa persona ese día. */
export function costePreferencia(
  problema: Problema,
  persona: number,
  dia: number,
  turno: Turno,
): number {
  if (turno === LIBRE) return 0;
  const { evita, pideLibrar } = problema.personas[persona];
  return (
    (evita.includes(turno) ? PENALIZA_EVITADO : 0) +
    (pideLibrar.includes(dia) ? PENALIZA_PEDIDO : 0)
  );
}

/** Personas que hay en cada turno de un día. */
export function coberturaDelDia(
  problema: Problema,
  cuadrante: Cuadrante,
  dia: number,
): [number, number, number, number] {
  const recuento: [number, number, number, number] = [0, 0, 0, 0];
  for (let p = 0; p < problema.personas.length; p++)
    recuento[cuadrante[p * problema.dias.length + dia]]++;
  return recuento;
}
