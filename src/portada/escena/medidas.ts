/** La foto mide 800 × 628; estas constantes la llevan al espacio de la escena. */
export const FOTO = { ancho: 800, alto: 628 } as const;
export const RELIEVE = { ancho: 200, alto: 157, celda: 4 } as const;

export const PIXELES_POR_UNIDAD = 150;
export const CENTRO = { x: 375, y: 285 } as const;

/** Más relieve da más volumen, pero deforma las facciones al girar. */
export const PROFUNDIDAD = 0.62;
export const PLANO_MEDIO = 0.35;

export const NIVEL_DEL_MAR = -0.98;

export type PixelesRetrato = {
  /** Brillo de la foto, 0–1. */
  brillo: Float32Array;
  /** 1 dentro de la figura, 0 fuera, con el borde suavizado. */
  figura: Float32Array;
  /** Profundidad estimada a partir de la foto, en una rejilla más gruesa. */
  relieve: Uint16Array;
};

export type DatosParticulas = {
  retrato: Float32Array;
  normal: Float32Array;
  brillo: Float32Array;
  formas: [Float32Array, Float32Array, Float32Array, Float32Array];
  azar: Float32Array;
};
