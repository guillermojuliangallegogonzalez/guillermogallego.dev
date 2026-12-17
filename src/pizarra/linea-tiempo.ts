import { idDe, type Id, type Operacion } from './crdt/operaciones';
import type { Replica } from './crdt/replica';
import { compararSellos } from './crdt/sello';
import { personaDe, TONOS, type Persona } from './paleta';

type Suceso =
  | { clase: 'cambio'; persona: Persona; peso: number; separadas: boolean }
  | { clase: 'corte' | 'union'; separadas: boolean };

const ANCHO_DE = { cambio: 25, corte: 76, union: 84 } as const;
const ALTO = 148;
const MEDIO = 66;
const BRAZO = 40;
const MAXIMO = 160;

/**
 * Dibuja la historia como dos hilos: juntos mientras las réplicas se hablan, separados
 * durante un corte y unidos otra vez cuando sus huellas coinciden.
 */
export class LineaTiempo {
  private sucesos: Suceso[] = [];
  private readonly conocidas = new Set<Id>();
  private readonly trazos = new Map<Id, Extract<Suceso, { clase: 'cambio' }>>();
  private pedida = false;

  constructor(private readonly marco: HTMLElement) {
    new ResizeObserver(() => this.pedir()).observe(marco);
  }

  /** Reconstruye la historia a partir de las bitácoras: primero lo común y después lo de cada cual. */
  reiniciar(ana: Replica, leo: Replica, cortadas: boolean): void {
    this.sucesos = [];
    this.conocidas.clear();
    this.trazos.clear();
    const soloAna = ana.faltantes(leo.version);
    const soloLeo = leo.faltantes(ana.version);
    const exclusivas = new Set(soloAna.map(idDe));
    this.registrar(ana.faltantes({}).filter((op) => !exclusivas.has(idDe(op))), false);
    if (cortadas) this.sucesos.push({ clase: 'corte', separadas: true });
    this.registrar([...soloAna, ...soloLeo].sort(compararSellos), cortadas);
    this.pedir();
  }

  registrar(ops: readonly Operacion[], separadas: boolean): void {
    for (const op of ops) {
      const id = idDe(op);
      if (this.conocidas.has(id)) continue;
      this.conocidas.add(id);
      const trazo = op.tipo === 'puntos' ? this.trazos.get(op.objeto) : undefined;
      if (trazo) {
        trazo.peso++;
        continue;
      }
      const suceso = { clase: 'cambio' as const, persona: personaDe(op.replica), peso: 1, separadas };
      this.sucesos.push(suceso);
      if (op.tipo === 'crear') this.trazos.set(id, suceso);
    }
    this.pedir();
  }

  separar(): void {
    this.sucesos.push({ clase: 'corte', separadas: true });
    this.pedir();
  }

  unir(): void {
    this.sucesos.push({ clase: 'union', separadas: false });
    this.pedir();
  }

  private pedir(): void {
    if (this.pedida) return;
    this.pedida = true;
    requestAnimationFrame(() => {
      this.pedida = false;
      this.pintar();
    });
  }

  private pintar(): void {
    const ancho = this.marco.clientWidth;
    if (ancho === 0) return;
    this.sucesos = this.sucesos.slice(-MAXIMO);
    const total = this.sucesos.reduce((suma, s) => suma + ANCHO_DE[s.clase], 0);
    // Siempre se ve el final; lo más antiguo se va saliendo por la izquierda.
    let x = Math.min(24, ancho - total - 34);
    let separacion = this.sucesos[0]?.separadas ? BRAZO : 0;
    const hilos: Record<Persona, string> = {
      ana: `M${x - 40} ${altura('ana', separacion)}H${x}`,
      leo: `M${x - 40} ${altura('leo', separacion)}H${x}`,
    };
    let marcas = '';
    for (const suceso of this.sucesos) {
      const siguiente = x + ANCHO_DE[suceso.clase];
      const nueva = suceso.separadas ? BRAZO : 0;
      for (const persona of ['ana', 'leo'] as const) {
        const [desde, hasta] = [altura(persona, separacion), altura(persona, nueva)];
        const centro = (x + siguiente) / 2;
        hilos[persona] += desde === hasta ? `H${siguiente}` : `C${centro} ${desde} ${centro} ${hasta} ${siguiente} ${hasta}`;
      }
      separacion = nueva;
      if (suceso.clase === 'cambio') {
        const y = nueva === 0 ? MEDIO : altura(suceso.persona, nueva);
        const radio = 5 + Math.min(4, suceso.peso / 8);
        marcas += `<circle cx="${siguiente}" cy="${y}" r="${radio}" class="${suceso.persona}"/>`;
      } else {
        const [texto, cx] = suceso.clase === 'corte' ? ['Sin red', x + 22] : ['Se unen', siguiente];
        marcas += `<circle cx="${cx}" cy="${MEDIO}" r="8" class="${suceso.clase}"/>`
          + `<text x="${cx}" y="${ALTO - 8}" text-anchor="middle">${texto}</text>`;
      }
      x = siguiente;
    }
    const trazo = (persona: Persona) =>
      `<path d="${hilos[persona]}H${Math.max(x + 34, ancho)}" stroke="${TONOS[persona === 'ana' ? 'cobre' : 'petroleo']}"/>`;
    this.marco.innerHTML = `<svg width="${ancho}" height="${ALTO}" aria-hidden="true">${trazo('ana')}${trazo('leo')}${marcas}</svg>`;
  }
}

const altura = (persona: Persona, separacion: number): number =>
  persona === 'ana' ? MEDIO - 2 - separacion : MEDIO + 2 + separacion;

/** Frase corta que describe una operación, para la lista de texto. */
export function describir(op: Operacion): string {
  switch (op.tipo) {
    case 'crear': return op.forma === 'nota' ? `crea la nota «${op.props.texto}»` : 'empieza un trazo';
    case 'puntos': return `alarga ${op.objeto} con ${op.puntos.length / 3} ${op.puntos.length === 3 ? 'punto' : 'puntos'}`;
    case 'lapida': return op.puesta ? `borra ${op.objeto}` : `recupera ${op.objeto}`;
    case 'poner': return `cambia ${({ posicion: 'la posición', color: 'el color', texto: 'el texto', capa: 'el orden' })[op.prop]} de ${op.objeto}`;
  }
}
