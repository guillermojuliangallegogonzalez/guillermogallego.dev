import { Replica } from './crdt/replica';
import type { Color, Operacion } from './crdt/operaciones';
import { azarConSemilla } from './red/azar';

/** Tamaño del documento. Cada pantalla lo escala a lo que ocupe su pizarra. */
export const ANCHO = 800;
export const ALTO = 600;
export const NOTA = { ancho: 230, alto: 160 };

const redondear = (n: number): number => Math.round(n * 10) / 10;
type Punto = [x: number, y: number, grosor: number];
const aplanar = (puntos: Punto[]): number[] => puntos.flat().map(redondear);

/** Recorre de 0 a 1 en `pasos` y junta los puntos. */
const curva = (pasos: number, f: (t: number) => Punto): number[] =>
  aplanar(Array.from({ length: pasos + 1 }, (_, i) => f(i / pasos)));

/**
 * Dibujo con el que se abre la pizarra: una bahía de noche. Lo hacen dos réplicas con
 * operaciones normales y siempre salen las mismas, con los mismos identificadores: si dos
 * pestañas lo generan a la vez, al sincronizarse se reconocen como repetidas.
 */
export function dibujoInicial(): Operacion[] {
  const ana = new Replica('ana-inicio');
  const leo = new Replica('leo-inicio');
  const azar = azarConSemilla(8);
  const trazar = (r: Replica, color: Color, puntos: number[]) => r.alargarTrazo(r.crearTrazo(color), puntos);

  // Ana: la luna, grabada con líneas que engordan hacia la sombra.
  const luna = { x: 560, y: 190, r: 104 };
  trazar(ana, 'cobre', curva(56, (t) => {
    const a = -1.2 + t * Math.PI * 2.04;
    return [luna.x + Math.cos(a) * luna.r, luna.y + Math.sin(a) * luna.r, 3.4 + 1.6 * Math.sin(a + 0.6)];
  }));
  for (let dy = -92; dy <= 92; dy += 11.5) {
    const medio = Math.sqrt(luna.r ** 2 - dy ** 2) - 7;
    trazar(ana, 'cobre', curva(14, (t) => {
      const u = t * 2 - 1;
      const sombra = Math.max(0, (u * medio + dy * 0.7) / luna.r + 0.35);
      return [luna.x + u * medio, luna.y + dy + 5 * (1 - u * u), 1.3 + 5.6 * Math.min(1, sombra)];
    }));
  }

  // Leo: el mar. Las olas se separan y engordan al acercarse.
  for (let i = 0; i < 12; i++) {
    const cerca = i / 11;
    const y = 372 + 208 * cerca ** 1.35;
    const fase = azar() * 6;
    const inicio = i < 4 ? 236 - i * 12 : 18 + azar() * 46;
    const fin = 782 - azar() * 50;
    trazar(leo, 'petroleo', curva(46, (t) => {
      const x = inicio + (fin - inicio) * t;
      const ola = Math.sin(x / (34 + 40 * cerca) + fase) + 0.5 * Math.sin(x / (15 + 16 * cerca) + fase * 2);
      return [x, y + ola * (1.4 + 6.5 * cerca), 1.5 + cerca * 2.6 + ola * (0.3 + 0.7 * cerca)];
    }));
  }

  // Ana: el reflejo de la luna, entre ola y ola.
  for (let i = 0; i < 9; i++) {
    const cerca = i / 8;
    const largo = 26 + 62 * Math.sin(0.5 + cerca * 2.1) * (0.7 + azar() * 0.5);
    const x = luna.x + (azar() - 0.5) * 34;
    const y = 382 + 178 * cerca ** 1.3;
    trazar(ana, 'cobre', curva(8, (t) => [x + (t - 0.5) * largo * 2, y + Math.sin(t * 5 + i) * 2.4, 2.6 + cerca * 2.6]));
  }

  // Leo: el acantilado, por capas, y el faro encima.
  for (let i = 0; i < 7; i++) {
    const baja = i * 15;
    trazar(leo, 'petroleo', curva(22, (t) => {
      const x = 14 + t * (206 - i * 5);
      const perfil = 318 + 66 * t ** 3 + 7 * Math.sin(t * 9 + i * 0.7);
      return [x, perfil + baja * (1 - 0.45 * t), 4.4 - i * 0.42 + Math.sin(t * 11 + i) * 0.6];
    }));
  }
  const recto = (x1: number, y1: number, x2: number, y2: number, g: number) =>
    curva(6, (t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + Math.sin(t * 3) * 0.8, g]);
  for (const linea of [
    recto(91, 316, 100, 232, 4.4), recto(139, 318, 130, 232, 4.4), recto(88, 232, 142, 232, 5.2),
    recto(103, 230, 103, 208, 3.4), recto(127, 230, 127, 208, 3.4),
    aplanar([[96, 208, 4], [106, 198, 4.2], [115, 188, 4.4], [124, 198, 4.2], [134, 208, 4]]),
    recto(97, 262, 133, 254, 8), recto(94, 290, 136, 281, 8),
  ]) trazar(leo, 'hueso', linea);

  // Ana: el haz del faro y unas estrellas.
  trazar(ana, 'cobre', recto(115, 220, 117, 220, 11));
  for (const [dx, dy] of [[300, -44], [318, -8], [300, 28]] as const) {
    trazar(ana, 'cobre', curva(14, (t) => [146 + dx * t * 0.86, 219 + dy * t * 0.86, 3.4 - 2.2 * t]));
  }
  for (const [x, y, g] of [
    [322, 60, 5], [398, 112, 3.4], [706, 64, 4.6], [748, 176, 3.4], [430, 44, 3], [724, 292, 3.6], [352, 300, 3], [676, 338, 2.8],
  ] as const) trazar(ana, 'hueso', [x, y, g]);

  ana.crearNota([156, 14], '¿Salimos el sábado?', 'cobre');
  leo.crearNota([44, 424], 'Yo llevo el café', 'petroleo');
  return [...ana.faltantes({}), ...leo.faltantes({})];
}

/** Dos gaviotas, para el ejemplo. */
export function gaviotas(x: number, y: number): number[][] {
  const ala = (cx: number, cy: number, e: number) => curva(22, (t) => {
    const u = t * 2 - 1;
    return [cx + u * 46 * e, cy - Math.sin(Math.abs(u) * 2.5) * 24 * e + Math.abs(u) * 6 * e, 3 + 4.5 * (1 - Math.abs(u))];
  });
  return [ala(x, y, 1), ala(x + 74, y + 38, 0.7)];
}

/** Un velero, para el ejemplo. */
export function velero(x: number, y: number): number[][] {
  return [
    aplanar([[x - 62, y, 5], [x - 46, y + 18, 6], [x - 20, y + 25, 6.5], [x + 16, y + 25, 6.5], [x + 42, y + 17, 6], [x + 62, y - 2, 5]]),
    curva(8, (t) => [x - 60 + 120 * t, y + 1 - Math.sin(t * 3.1) * 3, 4.5]),
    curva(12, (t) => [x - 2, y - 6 - 92 * t, 5]),
    curva(16, (t) => [x + 5 + Math.sin(t * Math.PI) * 14 + 44 * t, y - 94 + 82 * t, 4.5]),
    curva(8, (t) => [x + 49 - 43 * t, y - 12, 4]),
    curva(14, (t) => [x - 9 - 34 * t, y - 80 + 68 * t, 4.5]),
    curva(6, (t) => [x - 43 + 34 * t, y - 12, 4]),
  ];
}
