import { inject } from '@vercel/analytics';

/** Arranque común de todas las páginas. */
export function iniciarPagina(): void {
  if (import.meta.env.PROD) inject();
}

/** Busca un elemento que tiene que existir; si falta, el error dice cuál. */
export function el<T extends Element = HTMLElement>(selector: string, raiz: ParentNode = document): T {
  const encontrado = raiz.querySelector<T>(selector);
  if (!encontrado) throw new Error(`Falta el elemento ${selector}`);
  return encontrado;
}

export const sinMovimiento = matchMedia('(prefers-reduced-motion: reduce)').matches;
