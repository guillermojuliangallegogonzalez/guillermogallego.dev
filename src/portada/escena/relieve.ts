import { CENTRO, PIXELES_POR_UNIDAD, PLANO_MEDIO, PROFUNDIDAD, RELIEVE } from './medidas';

/** Profundidad interpolada en un píxel de la foto, ya en unidades de la escena. */
export function profundidadEn(relieve: Uint16Array, x: number, y: number): number {
  const { ancho, alto, celda } = RELIEVE;
  const u = Math.min(ancho - 1.01, Math.max(0, (x - 1.5) / celda));
  const v = Math.min(alto - 1.01, Math.max(0, (y - 1.5) / celda));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fu = u - i;
  const fv = v - j;
  const q = j * ancho + i;
  const arriba = relieve[q] * (1 - fu) + relieve[q + 1] * fu;
  const abajo = relieve[q + ancho] * (1 - fu) + relieve[q + ancho + 1] * fu;
  return ((arriba * (1 - fv) + abajo * fv) / 65535 - PLANO_MEDIO) * PROFUNDIDAD;
}

export const aEscenaX = (x: number): number => (x - CENTRO.x) / PIXELES_POR_UNIDAD;
export const aEscenaY = (y: number): number => (CENTRO.y - y) / PIXELES_POR_UNIDAD;
