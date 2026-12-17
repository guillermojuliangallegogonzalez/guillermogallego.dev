import { paginasTocadas, type Comparacion } from '../medicion';
import type { BaseDatos, Resultado } from '../motor/base-datos';
import { recorrerPlan } from '../motor/plan';
import { el } from '../../comun/pagina';
import { conDecimal, contar, plural } from './comun';
import { MapaPaginas } from './mapa';

/** Las dos mediciones de la misma consulta, frente a frente, y el interruptor del índice. */
export class VistaComparacion {
  private readonly interruptor: HTMLButtonElement;
  private readonly mapas: Record<'con' | 'sin', MapaPaginas>;
  private actual: Comparacion | null = null;

  constructor(private readonly raiz: HTMLElement, reducido: boolean, alCambiar: (c: Comparacion) => void) {
    this.interruptor = el<HTMLButtonElement>('#interruptor', raiz);
    this.mapas = {
      con: new MapaPaginas(el<HTMLCanvasElement>('#lado-con canvas', raiz), reducido),
      sin: new MapaPaginas(el<HTMLCanvasElement>('#lado-sin canvas', raiz), reducido),
    };
    this.interruptor.addEventListener('click', () => {
      if (this.actual) alCambiar(this.actual);
    });
  }

  ocultar(): void {
    this.raiz.hidden = true;
    this.actual = null;
  }

  mostrar(bd: BaseDatos, c: Comparacion): void {
    this.actual = c;
    this.raiz.hidden = false;
    el('#nombre-indice', this.raiz).textContent = c.indice.nombre;
    this.interruptor.hidden = c.primario;
    this.interruptor.setAttribute('aria-checked', String(c.estado !== 'quitado'));
    el('#nota-primario', this.raiz).hidden = !c.primario;

    const total = bd.tablas.get(c.indice.tabla)!.almacen.totalPaginas;
    this.pintarLado('con', c.con, c.estado === 'usado', c.indice.tabla, total);
    this.pintarLado('sin', c.sin, c.estado !== 'usado', c.indice.tabla, total);
    el('#conclusion', this.raiz).textContent = concluir(c);
  }

  private pintarLado(lado: 'con' | 'sin', { paginas, plan }: Resultado, enUso: boolean, tabla: string, total: number): void {
    const tarjeta = el(`#lado-${lado}`, this.raiz);
    tarjeta.classList.toggle('en-uso', enUso);
    el('.cifra', tarjeta).textContent = contar(paginas.total);
    el('.desglose', tarjeta).textContent = paginas.total === 0 ? 'No hace falta leer nada'
      : paginas.indice === 0 ? 'Todas de tablas'
      : `${contar(paginas.indice)} de índices y ${contar(paginas.tabla)} de tablas`;
    el('.en-marcha', tarjeta).hidden = !enUso;
    const tocadas = paginasTocadas(plan!, tabla);
    el('.leyenda', tarjeta).textContent = `${contar(tocadas.size)} de las ${contar(total)} páginas de ${tabla}`;
    this.mapas[lado].mostrar(total, tocadas, `Mapa de la tabla ${tabla}: se leen ${contar(tocadas.size)} de sus ${contar(total)} páginas.`);
  }
}

function concluir({ con, sin, estado, indice }: Comparacion): string {
  const [a, b] = [con.paginas.total, sin.paginas.total];
  if (a === b) return 'Con el índice y sin él se leen las mismas páginas.';
  if (a < b) {
    const mejora = a === 0 ? 'no hace falta leer ninguna página' : `se leen ${b / a >= 10 ? contar(b / a) : conDecimal(b / a)} veces menos páginas`;
    return estado === 'quitado' ? `Vuelve a poner el índice: con él ${mejora}.` : `Con el índice ${mejora}.`;
  }
  if (estado === 'usado') {
    return `Con el índice se leen ${plural(a - b, 'página', 'páginas')} más. El planificador también cuenta las filas que se ahorra procesar.`;
  }
  const deMas = `Con el índice se leerían ${plural(a - b, 'página', 'páginas')} más.`;
  const descarte = recorrerPlan(sin.plan!)
    .flatMap((n) => (n.tipo === 'tabla' ? n.alternativas.map((x) => ({ ...x, elegido: n.coste })) : []))
    .find((x) => x.indice === indice.nombre);
  if (estado !== 'descartado' || !descarte) return deMas;
  return `${deMas} El planificador lo calculó antes de empezar (coste ${contar(descarte.coste)} frente a ${contar(descarte.elegido)}) y eligió la tabla.`;
}
