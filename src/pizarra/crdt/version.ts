/**
 * Vector de versión: cuántas operaciones seguidas tengo de cada réplica.
 * `{ ana: 12, leo: 7 }` significa «tengo de la 1 a la 12 de Ana y de la 1 a la 7 de Leo».
 * Comparar dos vectores basta para saber qué le falta a cada lado.
 */
export type Version = Readonly<Record<string, number>>;

/** ¿`a` contiene todo lo que contiene `b`? */
export function cubre(a: Version, b: Version): boolean {
  return Object.entries(b).every(([replica, cuantas]) => (a[replica] ?? 0) >= cuantas);
}

export function mismaVersion(a: Version, b: Version): boolean {
  return cubre(a, b) && cubre(b, a);
}

/** El máximo de los dos, réplica a réplica. */
export function fundirVersiones(a: Version, b: Version): Version {
  const union: Record<string, number> = { ...a };
  for (const [replica, cuantas] of Object.entries(b)) {
    union[replica] = Math.max(union[replica] ?? 0, cuantas);
  }
  return union;
}
