import { COLORES, type Operacion } from './operaciones';

/** Texto con el que se guardan y viajan las operaciones. */
export const aTexto = (ops: readonly Operacion[]): string => JSON.stringify(ops);

/** Lee operaciones de un texto. Lo que no tenga la forma esperada se descarta. */
export function desdeTexto(texto: string): Operacion[] {
  return filtrarOperaciones(analizar(texto));
}

export function filtrarOperaciones(dato: unknown): Operacion[] {
  return Array.isArray(dato) ? dato.filter(esOperacion) : [];
}

export function analizar(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

type Ficha = Record<string, unknown>;

const esFicha = (d: unknown): d is Ficha => typeof d === 'object' && d !== null;
const esEntero = (d: unknown): boolean => Number.isSafeInteger(d) && (d as number) > 0;
const esNumero = (d: unknown): boolean => Number.isFinite(d);

const valorValido: Record<string, (d: unknown) => boolean> = {
  posicion: (d) => Array.isArray(d) && d.length === 2 && d.every(esNumero),
  color: (d) => (COLORES as readonly unknown[]).includes(d),
  texto: (d) => typeof d === 'string',
  capa: esNumero,
};

function esOperacion(d: unknown): d is Operacion {
  if (!esFicha(d) || typeof d.replica !== 'string' || !esEntero(d.sec) || !esEntero(d.reloj)) return false;
  if (d.tipo === 'crear') {
    const props = d.props;
    return (d.forma === 'trazo' || d.forma === 'nota') && esFicha(props)
      && Object.entries(valorValido).every(([prop, vale]) => vale(props[prop]));
  }
  if (typeof d.objeto !== 'string') return false;
  if (d.tipo === 'puntos') return Array.isArray(d.puntos) && d.puntos.length % 3 === 0 && d.puntos.every(esNumero);
  if (d.tipo === 'lapida') return typeof d.puesta === 'boolean';
  return d.tipo === 'poner' && typeof d.prop === 'string'
    && Object.hasOwn(valorValido, d.prop) && valorValido[d.prop]!(d.valor);
}
