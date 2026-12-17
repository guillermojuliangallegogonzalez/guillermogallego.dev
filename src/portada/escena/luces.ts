import { Vector3 } from 'three';

export type NombreLuz = 'cobre' | 'hielo' | 'jade';

/** Cada luz es una rampa de un solo tono y un acento que solo sale a contraluz. */
export const LUCES: Record<NombreLuz, { rampa: [string, string, string, string]; acento: string }> = {
  cobre: { rampa: ['#04070a', '#13222a', '#71868b', '#f4ebdd'], acento: '#ff7a3d' },
  hielo: { rampa: ['#06070c', '#1d2233', '#7c849a', '#f0f3fa'], acento: '#8fb4ff' },
  jade: { rampa: ['#030908', '#0d2825', '#5d8a80', '#ebf3e8'], acento: '#9df0c4' },
};

export const aVector = (hex: string): Vector3 =>
  new Vector3(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
