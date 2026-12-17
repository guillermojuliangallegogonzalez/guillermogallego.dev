import type { Color } from './crdt/operaciones';

export type Persona = 'ana' | 'leo';

export const TONOS: Record<Color, string> = { cobre: '#ffa276', petroleo: '#8fb3bd', hueso: '#f1e9dc' };
export const NOMBRE_COLOR: Record<Color, string> = { cobre: 'cobre', petroleo: 'azul petróleo', hueso: 'hueso' };
export const TINTA_OSCURA = '#0a0d0f';

export const NOMBRE: Record<Persona, string> = { ana: 'Ana', leo: 'Leo' };
export const COLOR_DE: Record<Persona, Color> = { ana: 'cobre', leo: 'petroleo' };
export const otraPersona = (p: Persona): Persona => (p === 'ana' ? 'leo' : 'ana');

/** Las réplicas se llaman `ana-x3f…`: la persona va delante y la sesión detrás. */
export const personaDe = (replica: string): Persona => (replica.startsWith('leo') ? 'leo' : 'ana');
