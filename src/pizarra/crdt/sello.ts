/**
 * Sello lógico de Lamport. No mide la hora: solo garantiza que, si una operación
 * se hizo conociendo otra, su número es mayor. Los empates (cambios hechos a la vez,
 * sin conocerse) se resuelven con el nombre de la réplica, igual en todas partes.
 */
export interface Sello {
  readonly reloj: number;
  readonly replica: string;
}

/** Negativo si `a` va antes que `b`, positivo si va después y 0 si son el mismo. */
export function compararSellos(a: Sello, b: Sello): number {
  if (a.reloj !== b.reloj) return a.reloj - b.reloj;
  if (a.replica === b.replica) return 0;
  return a.replica < b.replica ? -1 : 1;
}

/** Registro «gana la última escritura»: un valor y el sello de quien lo escribió. */
export interface Registro<T> {
  readonly valor: T;
  readonly sello: Sello;
}

/** Se queda con la escritura de sello mayor. El orden en que lleguen da igual. */
export function fundirRegistro<T>(actual: Registro<T>, nuevo: Registro<T>): Registro<T> {
  return compararSellos(nuevo.sello, actual.sello) > 0 ? nuevo : actual;
}
