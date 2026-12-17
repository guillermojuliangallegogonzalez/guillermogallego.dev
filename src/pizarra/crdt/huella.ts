/**
 * FNV-1a de 32 bits: resume un texto en ocho cifras hexadecimales.
 * Sirve para comparar dos estados de un vistazo, no para proteger nada.
 */
export function fnv1a(texto: string, semilla = 0x811c9dc5): number {
  let h = semilla;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const enHexadecimal = (n: number): string => n.toString(16).padStart(8, '0');
