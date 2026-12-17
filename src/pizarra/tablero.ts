import { el, sinMovimiento } from '../comun/pagina';
import type { Objeto } from './crdt/documento';
import { COLORES, type Id, type Operacion } from './crdt/operaciones';
import type { Replica } from './crdt/replica';
import { ALTO, ANCHO, NOTA } from './escena';
import { COLOR_DE, NOMBRE, NOMBRE_COLOR, otraPersona, personaDe, type Persona } from './paleta';
import { cajaDe, Pintor } from './pintor';
import type { Presencia } from './red/mensajes';
import { Pluma } from './trazo';

type Herramienta = 'lapiz' | 'nota' | 'mover' | 'borrar';
type Punto = [x: number, y: number];

/** Lo que el tablero cuenta hacia fuera. */
export interface Salidas {
  presencia(cursor: Presencia['cursor'], arrastre: Presencia['arrastre']): void;
  /** Mensaje para lectores de pantalla. */
  decir(texto: string): void;
}

/** Un gesto en curso: de que baja el puntero a que se levanta. */
interface Gesto {
  puntero: number;
  mover(punto: Punto, evento: PointerEvent): void;
  soltar(punto: Punto): void;
  cancelar(): void;
}

const CADA_LOTE = 60;
const CADA_PRESENCIA = 50;
const FLECHAS: Record<string, Punto> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Una pizarra en pantalla: convierte puntero y teclado en cambios de su réplica. */
export class Tablero {
  readonly raiz: HTMLElement;
  readonly pintor: Pintor;
  private replica!: Replica;
  private herramienta: Herramienta = 'lapiz';
  private gesto: Gesto | null = null;
  private ultimaPresencia = 0;
  private readonly lienzo: HTMLElement;
  private readonly notas: HTMLElement;
  private readonly editor: HTMLTextAreaElement;
  private readonly acciones: HTMLElement;
  private readonly botonDeshacer: HTMLButtonElement;
  private readonly botonesNota = new Map<Id, HTMLButtonElement>();
  private editando: { id: Id | null; posicion: Punto } | null = null;
  private empuje: { id: Id; posicion: Punto; espera: number } | null = null;
  private readonly arrastresAjenos = new Map<Id, number>();

  constructor(readonly persona: Persona, plantilla: HTMLTemplateElement, private readonly salidas: Salidas) {
    this.raiz = (plantilla.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
    this.raiz.id = `pizarra-${persona}`;
    this.raiz.classList.add(persona);
    el('.quien', this.raiz).textContent = NOMBRE[persona];
    this.lienzo = el('.lienzo', this.raiz);
    this.lienzo.setAttribute('aria-label', `Pizarra de ${NOMBRE[persona]}`);
    el('.herramientas', this.raiz).setAttribute('aria-label', `Herramientas de ${NOMBRE[persona]}`);
    this.notas = el('.notas', this.raiz);
    this.editor = el<HTMLTextAreaElement>('.editor', this.raiz);
    this.acciones = el('.acciones', this.raiz);
    this.botonDeshacer = el<HTMLButtonElement>('[data-hacer="deshacer"]', this.raiz);
    const [fondo, viva] = [...this.raiz.querySelectorAll('canvas')] as [HTMLCanvasElement, HTMLCanvasElement];
    this.pintor = new Pintor(this.lienzo, fondo, viva);

    this.escucharHerramientas();
    this.escucharPuntero();
    this.escucharNotas();
    this.escucharEditor();
    this.escucharAcciones();
  }

  usar(replica: Replica): void {
    this.gesto?.cancelar();
    this.gesto = null;
    this.editando = null;
    this.editor.hidden = true;
    clearTimeout(this.empuje?.espera);
    this.empuje = null;
    this.replica = replica;
    this.pintor.usar(replica);
    this.ponerAlDia();
  }

  /** Han cambiado objetos de la réplica, por esta persona o por otra. */
  cambiar(ops: readonly Operacion[], llegada: 'propia' | 'en directo' | 'fusion'): void {
    this.pintor.cambiar(ops, llegada);
    for (const op of ops) {
      if (op.tipo === 'poner' && op.prop === 'posicion' && this.arrastresAjenos.has(op.objeto)) this.soltarAjeno(op.objeto);
    }
    this.ponerAlDia();
  }

  /** Dónde está la otra persona y qué lleva en la mano. */
  ver({ cursor, arrastre }: Presencia): void {
    this.pintor.mostrarCursor(otraPersona(this.persona), cursor);
    if (!arrastre) return;
    const { objeto, x, y } = arrastre;
    clearTimeout(this.arrastresAjenos.get(objeto));
    // Si no llega el aviso de que lo ha soltado, se suelta solo.
    this.arrastresAjenos.set(objeto, window.setTimeout(() => this.soltarAjeno(objeto), 1500));
    this.pintor.arrastrar(objeto, [x, y]);
  }

  private soltarAjeno(objeto: Id): void {
    clearTimeout(this.arrastresAjenos.get(objeto));
    this.arrastresAjenos.delete(objeto);
    this.pintor.arrastrar(objeto, null);
  }

  // --- Dibujar y mover sin manos, para el ejemplo ---------------------------

  async trazarSolo(puntos: readonly number[], esperar: (ms: number) => Promise<void>): Promise<void> {
    const trazo = this.replica.crearTrazo(COLOR_DE[this.persona]);
    const porLote = sinMovimiento ? puntos.length : 6;
    this.pintor.empezar(trazo);
    try {
      for (let i = 0; i < puntos.length; i += porLote) {
        const lote = puntos.slice(i, i + porLote);
        this.replica.alargarTrazo(trazo, lote);
        this.senalar([lote.at(-3)!, lote.at(-2)!]);
        await esperar(38);
      }
    } finally {
      this.pintor.terminar(trazo);
    }
  }

  async moverSolo(id: Id, destino: Punto, esperar: (ms: number) => Promise<void>): Promise<Operacion | null> {
    const origen = this.replica.documento.objetos.get(id)!.registros.posicion.valor;
    const pasos = sinMovimiento ? 1 : 36;
    try {
      for (let i = 1; i <= pasos; i++) {
        const t = i / pasos;
        const suave = t * t * (3 - 2 * t);
        const arco = Math.sin(t * Math.PI) * -26;
        const punto: Punto = [origen[0] + (destino[0] - origen[0]) * suave, origen[1] + (destino[1] - origen[1]) * suave + arco];
        this.pintor.arrastrar(id, punto);
        this.pintor.ajustar(id);
        this.senalar([punto[0] + NOTA.ancho * 0.7, punto[1] + NOTA.alto * 0.7], { objeto: id, x: punto[0], y: punto[1] });
        await esperar(26);
      }
      return this.replica.poner(id, 'posicion', destino);
    } finally {
      this.pintor.arrastrar(id, null);
    }
  }

  /** Enseña el cursor propio también aquí: en el ejemplo no hay ratón que seguir. */
  private senalar(punto: Punto, arrastre: Presencia['arrastre'] = null): void {
    this.pintor.mostrarCursor(this.persona, punto);
    this.salidas.presencia(punto, arrastre);
  }

  // --- Herramientas ---------------------------------------------------------

  private escucharHerramientas(): void {
    el('.herramientas', this.raiz).addEventListener('click', (evento) => {
      const boton = (evento.target as Element).closest('button');
      if (!boton) return;
      if (boton.dataset.hacer === 'deshacer') {
        this.deshacer();
        return;
      }
      this.elegir(boton.dataset.herramienta as Herramienta);
      // Con teclado no hay dónde tocar, así que la nota se abre directamente en el centro.
      if (this.herramienta === 'nota' && evento.detail === 0) {
        this.editar(null, [(ANCHO - NOTA.ancho) / 2, (ALTO - NOTA.alto) / 2]);
      }
    });
    this.raiz.addEventListener('keydown', (evento) => {
      if (evento.target === this.editor || evento.shiftKey) return;
      if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === 'z') {
        evento.preventDefault();
        this.deshacer();
      }
    });
  }

  private elegir(herramienta: Herramienta): void {
    this.herramienta = herramienta;
    this.lienzo.dataset.herramienta = herramienta;
    for (const boton of this.raiz.querySelectorAll<HTMLElement>('[data-herramienta]')) {
      if (boton !== this.lienzo) boton.setAttribute('aria-pressed', String(boton.dataset.herramienta === herramienta));
    }
    if (herramienta !== 'mover') this.seleccionar(null);
  }

  private deshacer(): void {
    this.asentarEmpuje();
    const hechas = this.replica.deshacer();
    this.ponerAlDia();
    this.salidas.decir(hechas.length > 0 ? `Deshecho el último cambio de ${NOMBRE[this.persona]}` : 'No queda nada que deshacer');
  }

  // --- Puntero --------------------------------------------------------------

  private escucharPuntero(): void {
    const { lienzo } = this;
    const esControl = (evento: Event) => (evento.target as Element).closest('.acciones, .editor') !== null;
    // El foco lo lleva este código: sin esto, el navegador se lo quitaría a la nota al pulsar.
    lienzo.addEventListener('mousedown', (evento) => { if (!esControl(evento)) evento.preventDefault(); });

    lienzo.addEventListener('pointerdown', (evento) => {
      if (esControl(evento) || this.gesto || evento.button !== 0) return;
      const habiaEditor = this.editando !== null;
      this.cerrarEditor(true);
      this.asentarEmpuje();
      if (!lienzo.contains(document.activeElement)) lienzo.focus({ preventScroll: true });
      // Tocar fuera del editor solo lo cierra; no abre otra nota encima.
      if (habiaEditor && this.herramienta === 'nota') return;
      lienzo.setPointerCapture(evento.pointerId);
      const punto = this.pintor.aDocumento(evento.clientX, evento.clientY);
      this.gesto = this.empezarGesto(punto, evento);
      this.avisarPresencia(punto);
    });

    lienzo.addEventListener('pointermove', (evento) => {
      if (this.gesto && evento.pointerId !== this.gesto.puntero) return;
      const punto = this.pintor.aDocumento(evento.clientX, evento.clientY);
      if (this.gesto) {
        const juntos = evento.getCoalescedEvents?.() ?? [];
        for (const parcial of juntos.length > 0 ? juntos : [evento]) {
          this.gesto.mover(this.pintor.aDocumento(parcial.clientX, parcial.clientY), parcial);
        }
      }
      this.avisarPresencia(punto);
    });

    const acabar = (evento: PointerEvent, bien: boolean) => {
      const { gesto } = this;
      if (!gesto || evento.pointerId !== gesto.puntero) return;
      this.gesto = null;
      if (bien) gesto.soltar(this.pintor.aDocumento(evento.clientX, evento.clientY));
      else gesto.cancelar();
    };
    lienzo.addEventListener('pointerup', (evento) => acabar(evento, true));
    lienzo.addEventListener('pointercancel', (evento) => acabar(evento, false));
    lienzo.addEventListener('pointerleave', (evento) => {
      if (!this.gesto && evento.pointerType === 'mouse') this.salidas.presencia(null, null);
    });
  }

  private empezarGesto(punto: Punto, evento: PointerEvent): Gesto {
    const margen = evento.pointerType === 'touch' ? 16 : 7;
    switch (this.herramienta) {
      case 'lapiz': return this.gestoLapiz(punto, evento);
      case 'mover': return this.gestoMover(punto, evento.pointerId, margen);
      case 'borrar': return this.gestoBorrar(punto, evento.pointerId, margen);
      case 'nota': return this.gestoNota(evento.pointerId);
    }
  }

  private gestoLapiz(inicio: Punto, evento: PointerEvent): Gesto {
    const pluma = new Pluma();
    const trazo = this.replica.crearTrazo(COLOR_DE[this.persona]);
    let lote = pluma.mover(...inicio, evento.timeStamp, presionDe(evento));
    const enviar = () => {
      const listo = lote;
      lote = [];
      this.pintor.esbozar(trazo, []);
      this.replica.alargarTrazo(trazo, listo);
    };
    this.pintor.empezar(trazo);
    enviar();
    const temporizador = setInterval(enviar, CADA_LOTE);
    const acabar = () => {
      clearInterval(temporizador);
      enviar();
      this.pintor.terminar(trazo);
    };
    return {
      puntero: evento.pointerId,
      mover: (punto, parcial) => {
        lote = [...lote, ...pluma.mover(...punto, parcial.timeStamp, presionDe(parcial))];
        this.pintor.esbozar(trazo, lote);
      },
      soltar: (punto) => {
        lote = [...lote, ...pluma.levantar(...punto)];
        acabar();
      },
      cancelar: acabar,
    };
  }

  private gestoMover(inicio: Punto, puntero: number, margen: number): Gesto {
    const objeto = this.pintor.objetoEn(...inicio, margen);
    const yaElegido = objeto !== undefined && objeto.id === this.pintor.seleccion;
    this.seleccionar(objeto?.id ?? null);
    if (!objeto) return { puntero, mover() {}, soltar() {}, cancelar() {} };
    // Los trazos no tienen botón: el foco va al lienzo para que las teclas no actúen sobre otra nota.
    (this.botonesNota.get(objeto.id) ?? this.lienzo).focus({ preventScroll: true });

    const origen = objeto.registros.posicion.valor;
    let destino: Punto | null = null;
    return {
      puntero,
      mover: (punto) => {
        const [dx, dy] = [punto[0] - inicio[0], punto[1] - inicio[1]];
        if (!destino && Math.hypot(dx, dy) < 6) return;
        destino = dentro(objeto, [origen[0] + dx, origen[1] + dy]);
        this.acciones.hidden = true;
        this.pintor.arrastrar(objeto.id, destino);
        this.pintor.ajustar(objeto.id);
        this.avisarPresencia(punto, { objeto: objeto.id, x: destino[0], y: destino[1] });
      },
      soltar: () => {
        if (destino) this.replica.poner(objeto.id, 'posicion', destino);
        else if (yaElegido && objeto.forma === 'nota') this.editar(objeto.id, [...origen]);
        this.pintor.arrastrar(objeto.id, null);
        this.colocarAcciones();
      },
      cancelar: () => {
        this.pintor.arrastrar(objeto.id, null);
        this.colocarAcciones();
      },
    };
  }

  private gestoBorrar(inicio: Punto, puntero: number, margen: number): Gesto {
    let anterior = inicio;
    const pasar = (punto: Punto) => {
      // Se mira también entre medias: con un gesto rápido los avisos llegan muy separados.
      const pasos = Math.max(1, Math.ceil(Math.hypot(punto[0] - anterior[0], punto[1] - anterior[1]) / 12));
      for (let i = 1; i <= pasos; i++) {
        const t = i / pasos;
        const objeto = this.pintor.objetoEn(
          anterior[0] + (punto[0] - anterior[0]) * t, anterior[1] + (punto[1] - anterior[1]) * t, margen,
        );
        if (objeto && !this.pintor.condenados.has(objeto.id)) this.pintor.condenar(objeto.id);
      }
      anterior = punto;
    };
    pasar(inicio);
    return {
      puntero,
      mover: pasar,
      soltar: () => {
        const objetos = [...this.pintor.condenados];
        this.replica.borrar(objetos);
        this.pintor.absolver();
      },
      cancelar: () => this.pintor.absolver(),
    };
  }

  private gestoNota(puntero: number): Gesto {
    return {
      puntero,
      mover() {},
      soltar: (punto) => {
        const debajo = this.pintor.objetoEn(...punto, 0);
        if (debajo?.forma === 'nota') this.editar(debajo.id, [...debajo.registros.posicion.valor]);
        else this.editar(null, limitar([punto[0] - NOTA.ancho / 2, punto[1] - NOTA.alto / 2]));
      },
      cancelar() {},
    };
  }

  private avisarPresencia(cursor: Punto, arrastre: Presencia['arrastre'] = null): void {
    const ahora = performance.now();
    if (ahora - this.ultimaPresencia < CADA_PRESENCIA) return;
    this.ultimaPresencia = ahora;
    this.salidas.presencia(cursor, arrastre);
  }

  // --- Notas con teclado ----------------------------------------------------

  /**
   * Las notas se pintan en el canvas, que un lector de pantalla no ve. Cada una tiene
   * encima un botón transparente, en el mismo sitio, que recibe el foco y las teclas.
   */
  private ponerAlDia(): void {
    const notas = this.replica.documento.visibles().filter((o) => o.forma === 'nota');
    const ids = new Set(notas.map((n) => n.id));
    for (const [id, boton] of this.botonesNota) {
      if (ids.has(id)) continue;
      if (boton === document.activeElement) this.lienzo.focus({ preventScroll: true });
      boton.remove();
      this.botonesNota.delete(id);
    }
    for (const nota of notas) {
      let boton = this.botonesNota.get(nota.id);
      if (!boton) {
        boton = document.createElement('button');
        boton.type = 'button';
        boton.dataset.id = nota.id;
        boton.setAttribute('aria-describedby', 'ayuda-notas');
        this.botonesNota.set(nota.id, boton);
        this.notas.append(boton);
      }
      const { posicion, texto, color } = nota.registros;
      this.colocarBoton(boton, posicion.valor);
      boton.setAttribute('aria-label',
        `Nota de ${NOMBRE[personaDe(nota.autor)]}, color ${NOMBRE_COLOR[color.valor]}: ${texto.valor || 'sin texto'}`);
    }
    const { seleccion } = this.pintor;
    if (seleccion && !this.replica.documento.visibles().some((o) => o.id === seleccion)) this.seleccionar(null);
    else if (!this.gesto) this.colocarAcciones();
    this.botonDeshacer.setAttribute('aria-disabled', String(!this.replica.puedeDeshacer));
  }

  private colocarBoton(boton: HTMLElement, [x, y]: readonly [number, number]): void {
    boton.style.left = `${(x / ANCHO) * 100}%`;
    boton.style.top = `${(y / ALTO) * 100}%`;
  }

  private escucharNotas(): void {
    const idDelFoco = (evento: Event) => (evento.target as HTMLElement).dataset.id;
    this.notas.addEventListener('focusin', (evento) => this.seleccionar(idDelFoco(evento) ?? null));
    // Los lectores de pantalla activan el botón sin pasar por el teclado.
    this.notas.addEventListener('click', (evento) => {
      const id = idDelFoco(evento);
      if (id) this.hacer('editar', id);
    });
    this.lienzo.addEventListener('focusout', (evento) => {
      this.asentarEmpuje();
      if (!this.lienzo.contains(evento.relatedTarget as Node | null)) this.seleccionar(null);
    });
    this.notas.addEventListener('keydown', (evento) => {
      const id = idDelFoco(evento);
      if (!id || evento.ctrlKey || evento.metaKey || evento.altKey) return;
      const flecha = FLECHAS[evento.key];
      if (flecha) this.empujar(id, flecha, evento.shiftKey ? 48 : 12);
      else if (evento.key === 'Enter') this.hacer('editar', id);
      else if (evento.key === 'Delete' || evento.key === 'Backspace') this.hacer('borrar', id);
      else if (evento.key.toLowerCase() === 'c') this.hacer('color', id);
      else if (evento.key.toLowerCase() === 'f') this.hacer('frente', id);
      else return;
      evento.preventDefault();
    });
  }

  /** Mueve con las flechas. Varias pulsaciones seguidas acaban siendo un solo cambio. */
  private empujar(id: Id, [dx, dy]: Punto, cuanto: number): void {
    if (this.empuje && this.empuje.id !== id) this.asentarEmpuje();
    clearTimeout(this.empuje?.espera);
    const [x, y] = this.empuje?.posicion ?? this.replica.documento.objetos.get(id)!.registros.posicion.valor;
    const posicion = limitar([x + dx * cuanto, y + dy * cuanto]);
    this.empuje = { id, posicion, espera: window.setTimeout(() => this.asentarEmpuje(), 450) };
    this.pintor.arrastrar(id, posicion);
    this.pintor.ajustar(id);
    this.colocarBoton(this.botonesNota.get(id)!, posicion);
    this.colocarAcciones();
    this.salidas.presencia([posicion[0] + 20, posicion[1] + 20], { objeto: id, x: posicion[0], y: posicion[1] });
  }

  private asentarEmpuje(): void {
    if (!this.empuje) return;
    const { id, posicion, espera } = this.empuje;
    clearTimeout(espera);
    this.empuje = null;
    this.replica.poner(id, 'posicion', posicion);
    this.pintor.arrastrar(id, null);
    this.salidas.decir('Nota movida');
  }

  // --- Acciones sobre lo seleccionado ---------------------------------------

  private escucharAcciones(): void {
    this.acciones.addEventListener('click', (evento) => {
      const accion = (evento.target as Element).closest('button')?.dataset.accion;
      if (accion && this.pintor.seleccion) this.hacer(accion, this.pintor.seleccion);
    });
  }

  private hacer(accion: string, id: Id): void {
    this.asentarEmpuje();
    const objeto = this.replica.documento.objetos.get(id);
    if (!objeto) return;
    const { color, posicion } = objeto.registros;
    if (accion === 'editar') this.editar(id, [...posicion.valor]);
    if (accion === 'frente') {
      this.replica.traerAlFrente(id);
      this.salidas.decir('Al frente');
    }
    if (accion === 'color') {
      const siguiente = COLORES[(COLORES.indexOf(color.valor) + 1) % COLORES.length]!;
      this.replica.poner(id, 'color', siguiente);
      this.salidas.decir(`Color ${NOMBRE_COLOR[siguiente]}`);
    }
    if (accion === 'borrar') {
      this.replica.borrar([id]);
      this.lienzo.focus({ preventScroll: true });
      this.salidas.decir('Borrado');
    }
  }

  private seleccionar(id: Id | null): void {
    if (this.pintor.seleccion === id) return;
    this.pintor.seleccion = id;
    this.pintor.ensuciar();
    this.colocarAcciones();
  }

  /** Pone los botones encima de lo seleccionado o, si no caben, debajo. */
  private colocarAcciones(): void {
    const objeto = this.pintor.seleccion ? this.replica.documento.objetos.get(this.pintor.seleccion) : undefined;
    this.acciones.hidden = !objeto || this.editando !== null;
    if (!objeto || this.acciones.hidden) return;
    el<HTMLElement>('[data-accion="editar"]', this.acciones).hidden = objeto.forma !== 'nota';
    const caja = cajaDe(objeto);
    const [x, y] = this.empuje?.id === objeto.id ? this.empuje.posicion : objeto.registros.posicion.valor;
    const px = this.lienzo.clientHeight / ALTO;
    const [arriba, abajo] = [(y + caja.y) * px, (y + caja.y + caja.alto) * px];
    const alto = 72;
    const cima = arriba >= alto ? arriba - alto : abajo + alto <= this.lienzo.clientHeight ? abajo + 16 : 8;
    this.acciones.style.setProperty('--x', `${((x + caja.x + caja.ancho / 2) / ANCHO) * 100}%`);
    this.acciones.style.top = `${cima}px`;
  }

  // --- Editor de notas ------------------------------------------------------

  private escucharEditor(): void {
    this.editor.addEventListener('blur', () => this.cerrarEditor(true));
    this.editor.addEventListener('keydown', (evento) => {
      if (evento.isComposing) return;
      if (evento.key === 'Escape' || (evento.key === 'Enter' && !evento.shiftKey)) {
        evento.preventDefault();
        const id = this.cerrarEditor(evento.key === 'Enter');
        (id && this.botonesNota.get(id) || this.lienzo).focus({ preventScroll: true });
      }
    });
  }

  private editar(id: Id | null, posicion: Punto): void {
    const registros = id ? this.replica.documento.objetos.get(id)?.registros : undefined;
    this.editando = { id, posicion };
    this.editor.value = registros?.texto.valor ?? '';
    this.editor.dataset.color = registros?.color.valor ?? COLOR_DE[this.persona];
    this.editor.style.setProperty('--x', `${(posicion[0] / ANCHO) * 100}%`);
    this.editor.style.setProperty('--y', `${(posicion[1] / ALTO) * 100}%`);
    this.editor.hidden = false;
    this.colocarAcciones();
    this.editor.focus({ preventScroll: true });
    this.editor.select();
  }

  /** Cierra el editor y, si se guarda, crea o cambia la nota. Devuelve la nota que se editaba. */
  private cerrarEditor(guardar: boolean): Id | null {
    if (!this.editando) return null;
    const { id, posicion } = this.editando;
    const texto = this.editor.value.trim().replace(/\s+/g, ' ');
    // Se apaga antes de ocultar: al perder el foco, el navegador vuelve a llamar aquí.
    this.editando = null;
    this.editor.hidden = true;
    if (!guardar || (!id && !texto)) {
      this.colocarAcciones();
      return id;
    }
    if (id) {
      this.replica.poner(id, 'texto', texto);
      this.colocarAcciones();
      return id;
    }
    const nueva = this.replica.crearNota(posicion, texto, COLOR_DE[this.persona]);
    this.elegir('mover');
    this.salidas.decir('Nota creada');
    return nueva;
  }
}

/** Presión del lápiz. Ratones y dedos no la miden y dan un valor fijo que no sirve. */
const presionDe = (evento: PointerEvent): number | null =>
  evento.pointerType === 'pen' && evento.pressure > 0 ? evento.pressure : null;

const limitar = ([x, y]: Punto): Punto => [
  Math.round(Math.max(0, Math.min(ANCHO - NOTA.ancho, x))),
  Math.round(Math.max(0, Math.min(ALTO - NOTA.alto, y))),
];

/** Impide sacar un objeto de la pizarra; de los trazos puede salirse la mitad. */
function dentro(objeto: Objeto, [x, y]: Punto): Punto {
  if (objeto.forma === 'nota') return limitar([x, y]);
  const caja = cajaDe(objeto);
  const [cx, cy] = [caja.x + caja.ancho / 2, caja.y + caja.alto / 2];
  return [
    Math.round(Math.max(-cx, Math.min(ANCHO - cx, x))),
    Math.round(Math.max(-cy, Math.min(ALTO - cy, y))),
  ];
}
