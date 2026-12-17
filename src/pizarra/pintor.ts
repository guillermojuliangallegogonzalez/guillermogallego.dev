import { sinMovimiento } from '../comun/pagina';
import { esVisible, type Objeto } from './crdt/documento';
import { idDe, type Id, type Operacion } from './crdt/operaciones';
import type { Replica } from './crdt/replica';
import { ALTO, ANCHO, NOTA } from './escena';
import { NOMBRE, TINTA_OSCURA, TONOS, type Persona } from './paleta';
import { contornear, muestrear, tocaTrazo } from './trazo';

type Punto = readonly [x: number, y: number];

/** Lo que se está viendo de un objeto, que va por detrás de lo que dice el documento. */
interface Vista {
  puntos: number;
  x: number;
  y: number;
  opacidad: number;
  /** De 1 a 0: resplandor de lo que acaba de llegar en una fusión. */
  brillo: number;
  /** No empieza a moverse hasta esta hora: escalona la llegada. */
  desde: number;
  /** Hasta cuándo sigue en la capa viva aunque ya esté quieto. */
  reposo: number;
  rastro: Punto | null;
}

interface Cursor { x: number; y: number; haciaX: number; haciaY: number; visto: number }

const LETRA = "'Host Grotesk Variable', system-ui, sans-serif";
const VIDA_CURSOR = 4000;

/**
 * Dibuja una réplica en dos capas: `fondo`, con lo que está quieto, y `viva`, con lo que
 * se mueve. Mientras dibujas solo se repinta la viva, y por eso el coste de cada fotograma
 * no depende de cuánto haya ya en la pizarra.
 */
export class Pintor {
  seleccion: Id | null = null;
  /** Objetos por los que ha pasado la goma y que se borrarán al soltar. */
  readonly condenados = new Set<Id>();
  /** Puntos recién dibujados que aún no son una operación: se enseñan sin esperar. */
  borrador: { id: Id; puntos: readonly number[] } | null = null;
  private replica!: Replica;
  private readonly vistas = new Map<Id, Vista>();
  private readonly vivos = new Set<Id>();
  private readonly enCurso = new Set<Id>();
  private readonly arrastres = new Map<Id, Punto>();
  private readonly cursores = new Map<Persona, Cursor>();
  private readonly siluetas = new Map<Id, { puntos: number; camino: Path2D }>();
  private readonly fondo: CanvasRenderingContext2D;
  private readonly viva: CanvasRenderingContext2D;
  private fondoSucio = true;
  private fotograma = 0;
  private anterior = 0;
  private escala = 1;
  private densidad = 1;

  constructor(private readonly marco: HTMLElement, fondo: HTMLCanvasElement, viva: HTMLCanvasElement) {
    this.fondo = fondo.getContext('2d')!;
    this.viva = viva.getContext('2d')!;
    new ResizeObserver(() => this.medir()).observe(marco);
    // Las notas se miden con la letra de la web: cuando termina de cargar, se repintan.
    void document.fonts.load(`500 20px ${LETRA}`).then(() => this.ensuciar());
    this.medir();
  }

  usar(replica: Replica): void {
    this.replica = replica;
    this.seleccion = null;
    this.borrador = null;
    for (const coleccion of [this.vistas, this.vivos, this.enCurso, this.arrastres, this.siluetas, this.cursores, this.condenados]) {
      coleccion.clear();
    }
    for (const objeto of replica.documento.objetos.values()) this.vistas.set(objeto.id, vistaAlDia(objeto));
    this.ensuciar();
  }

  // --- Avisos ---------------------------------------------------------------

  /** Han cambiado estos objetos. `llegada` dice cómo enseñarlo. */
  cambiar(ops: readonly Operacion[], llegada: 'propia' | 'en directo' | 'fusion'): void {
    const ahora = performance.now();
    const ids = new Set(ops.map((op) => (op.tipo === 'crear' ? idDe(op) : op.objeto)));
    let turno = 0;
    for (const id of ids) {
      const objeto = this.replica.documento.objetos.get(id);
      if (!objeto) continue;
      const vista = this.vistas.get(id);
      if (llegada === 'propia' || sinMovimiento) {
        const nueva = vistaAlDia(objeto);
        this.vistas.set(id, vista && !esVisible(objeto) && !sinMovimiento ? { ...nueva, opacidad: vista.opacidad } : nueva);
      } else if (!vista) {
        const [x, y] = objeto.registros.posicion.valor;
        this.vistas.set(id, { ...vistaAlDia(objeto), puntos: 0, opacidad: objeto.forma === 'nota' ? 0 : 1, x, y });
      }
      const actual = this.vistas.get(id)!;
      if (llegada === 'fusion' && !sinMovimiento) {
        actual.brillo = 1;
        actual.desde = ahora + Math.min(turno++ * 130, 1600);
        const [x, y] = objeto.registros.posicion.valor;
        if (Math.hypot(x - actual.x, y - actual.y) > 4) actual.rastro = [actual.x, actual.y];
      }
      this.avivar(id);
    }
  }

  /** Un trazo en curso se queda en la capa viva hasta que se termina. */
  empezar(id: Id): void {
    this.enCurso.add(id);
    this.avivar(id);
  }

  terminar(id: Id): void {
    this.enCurso.delete(id);
    this.pedir();
  }

  /** Enseña un objeto en otro sitio sin cambiar el documento, o deja de hacerlo. */
  arrastrar(id: Id, destino: Punto | null): void {
    if (destino) this.arrastres.set(id, destino);
    else this.arrastres.delete(id);
    this.avivar(id);
  }

  /** Pega la vista al arrastre: la mano propia no puede ir con retraso. */
  ajustar(id: Id): void {
    const vista = this.vistas.get(id);
    const destino = this.destino(id);
    if (vista && destino) [vista.x, vista.y] = destino;
  }

  esbozar(id: Id, puntos: readonly number[]): void {
    this.borrador = puntos.length > 0 ? { id, puntos } : null;
    this.pedir();
  }

  condenar(id: Id): void {
    this.condenados.add(id);
    this.ensuciar();
  }

  absolver(): void {
    this.condenados.clear();
    this.ensuciar();
  }

  mostrarCursor(persona: Persona, punto: Punto | null): void {
    const cursor = this.cursores.get(persona);
    if (!punto) this.cursores.delete(persona);
    else if (cursor) Object.assign(cursor, { haciaX: punto[0], haciaY: punto[1], visto: performance.now() });
    else this.cursores.set(persona, { x: punto[0], y: punto[1], haciaX: punto[0], haciaY: punto[1], visto: performance.now() });
    this.pedir();
  }

  ensuciar(): void {
    this.fondoSucio = true;
    this.pedir();
  }

  // --- Consultas ------------------------------------------------------------

  aDocumento(clienteX: number, clienteY: number): [number, number] {
    const caja = this.marco.getBoundingClientRect();
    return [((clienteX - caja.left) / caja.width) * ANCHO, ((clienteY - caja.top) / caja.height) * ALTO];
  }

  /** El objeto de más arriba en ese punto. El margen va en píxeles de pantalla. */
  objetoEn(x: number, y: number, margen: number): Objeto | undefined {
    const holgura = margen * (ANCHO / Math.max(1, this.marco.clientWidth));
    return this.replica.documento.visibles().reverse().find((objeto) => {
      const [ox, oy] = objeto.registros.posicion.valor;
      if (objeto.forma === 'trazo') return tocaTrazo(objeto.puntos, x - ox, y - oy, holgura);
      return x >= ox && y >= oy && x <= ox + NOTA.ancho && y <= oy + NOTA.alto;
    });
  }

  // --- Fotogramas -----------------------------------------------------------

  private medir(): void {
    this.densidad = Math.min(3, window.devicePixelRatio || 1);
    const ancho = Math.round(this.marco.clientWidth * this.densidad);
    const alto = Math.round(this.marco.clientHeight * this.densidad);
    if (ancho === 0 || alto === 0) return;
    for (const { canvas } of [this.fondo, this.viva]) {
      canvas.width = ancho;
      canvas.height = alto;
    }
    this.escala = ancho / ANCHO;
    this.ensuciar();
  }

  private avivar(id: Id): void {
    if (!this.vivos.has(id)) {
      this.vivos.add(id);
      this.fondoSucio = true;
    }
    this.pedir();
  }

  private pedir(): void {
    if (this.fotograma === 0 && this.replica) this.fotograma = requestAnimationFrame((ahora) => this.pintar(ahora));
  }

  private pintar(ahora: number): void {
    this.fotograma = 0;
    const paso = Math.min(50, ahora - this.anterior || 16) / 1000;
    this.anterior = ahora;
    for (const id of this.vivos) {
      if (!this.avanzar(id, ahora, paso) || this.enCurso.has(id) || this.arrastres.has(id)) continue;
      this.vivos.delete(id);
      this.fondoSucio = true;
    }
    const capas = this.replica.documento.visibles();
    if (this.fondoSucio) {
      this.fondoSucio = false;
      this.limpiar(this.fondo);
      for (const objeto of capas) if (!this.vivos.has(objeto.id)) this.dibujar(this.fondo, objeto);
    }
    this.limpiar(this.viva);
    for (const id of this.vivos) {
      const objeto = this.replica.documento.objetos.get(id);
      if (objeto && !esVisible(objeto)) this.dibujar(this.viva, objeto);
    }
    for (const objeto of capas) if (this.vivos.has(objeto.id)) this.dibujar(this.viva, objeto);
    this.dibujarSeleccion();
    this.dibujarCursores(ahora, paso);
    if (this.vivos.size > this.enCurso.size || this.cursores.size > 0) this.pedir();
  }

  /** Acerca lo que se ve a lo que hay. Devuelve true cuando ya coinciden. */
  private avanzar(id: Id, ahora: number, paso: number): boolean {
    const objeto = this.replica.documento.objetos.get(id);
    const vista = this.vistas.get(id);
    const destino = this.destino(id);
    if (!objeto || !vista || !destino) return true;
    if (ahora < vista.desde) return false;

    const visible = esVisible(objeto);
    const total = objeto.puntos.length / 3;
    const tiron = sinMovimiento ? 1 : 1 - Math.exp(-paso * 9);
    vista.puntos = Math.min(total, vista.puntos + Math.max(30 * paso, (total - vista.puntos) * tiron * 0.6));
    vista.x += (destino[0] - vista.x) * tiron;
    vista.y += (destino[1] - vista.y) * tiron;
    vista.opacidad += ((visible ? 1 : 0) - vista.opacidad) * (sinMovimiento ? 1 : 1 - Math.exp(-paso * 14));

    const quieto = vista.puntos >= total
      && Math.hypot(destino[0] - vista.x, destino[1] - vista.y) < 0.3
      && Math.abs((visible ? 1 : 0) - vista.opacidad) < 0.02;
    if (!quieto) {
      vista.reposo = ahora + 300;
      return false;
    }
    [vista.x, vista.y] = destino;
    vista.opacidad = visible ? 1 : 0;
    vista.brillo = Math.max(0, vista.brillo - paso / 1.1);
    if (vista.brillo === 0) vista.rastro = null;
    return vista.brillo === 0 && ahora > vista.reposo;
  }

  private destino(id: Id): Punto | undefined {
    return this.arrastres.get(id) ?? this.replica.documento.objetos.get(id)?.registros.posicion.valor;
  }

  private limpiar(ctx: CanvasRenderingContext2D): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(this.escala, 0, 0, this.escala, 0, 0);
  }

  // --- Dibujo ---------------------------------------------------------------

  private dibujar(ctx: CanvasRenderingContext2D, objeto: Objeto): void {
    const vista = this.vistas.get(objeto.id);
    if (!vista) return;
    const tono = TONOS[objeto.registros.color.valor];
    ctx.save();
    if (vista.rastro) this.dibujarRastro(ctx, vista, objeto, tono);
    ctx.globalAlpha = vista.opacidad * (this.condenados.has(objeto.id) ? 0.22 : 1);
    if (vista.brillo > 0) {
      ctx.shadowColor = tono;
      ctx.shadowBlur = 26 * vista.brillo * this.densidad;
    }
    ctx.translate(vista.x, vista.y);
    ctx.fillStyle = tono;
    if (objeto.forma === 'nota') this.dibujarNota(ctx, objeto.registros.texto.valor);
    else this.dibujarTrazo(ctx, objeto, vista);
    ctx.restore();
  }

  private dibujarTrazo(ctx: CanvasRenderingContext2D, objeto: Objeto, vista: Vista): void {
    const total = objeto.puntos.length / 3;
    if (this.borrador?.id === objeto.id) {
      const camino = new Path2D();
      contornear(muestrear([...objeto.puntos, ...this.borrador.puntos]), camino);
      ctx.fill(camino);
      return;
    }
    if (vista.puntos >= total) {
      ctx.fill(this.silueta(objeto));
      return;
    }
    const muestras = muestrear(objeto.puntos, vista.puntos);
    const camino = new Path2D();
    contornear(muestras, camino);
    ctx.fill(camino);
    const punta = muestras.at(-1);
    if (!punta || vista.brillo === 0) return;
    ctx.fillStyle = TONOS.hueso;
    ctx.beginPath();
    ctx.arc(punta.x, punta.y, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  private silueta(objeto: Objeto): Path2D {
    const puntos = objeto.puntos.length;
    const guardada = this.siluetas.get(objeto.id);
    if (guardada?.puntos === puntos) return guardada.camino;
    const camino = new Path2D();
    contornear(muestrear(objeto.puntos), camino);
    this.siluetas.set(objeto.id, { puntos, camino });
    return camino;
  }

  private dibujarNota(ctx: CanvasRenderingContext2D, texto: string): void {
    ctx.beginPath();
    ctx.roundRect(0, 0, NOTA.ancho, NOTA.alto, 20);
    ctx.fill();
    ctx.shadowBlur = 0;
    // Nunca por debajo de 14 px en pantalla, por pequeña que sea la pizarra.
    const cuerpo = Math.max(27, (14 * this.densidad) / this.escala);
    const margen = Math.min(20, cuerpo * 0.55);
    const linea = cuerpo * 1.2;
    ctx.font = `500 ${cuerpo}px ${LETRA}`;
    ctx.fillStyle = TINTA_OSCURA;
    ctx.textBaseline = 'top';
    const caben = Math.max(1, Math.floor((NOTA.alto - margen * 1.4) / linea));
    partirLineas(ctx, texto, NOTA.ancho - margen * 2, caben)
      .forEach((renglon, i) => ctx.fillText(renglon, margen, margen + i * linea));
  }

  /** Línea de puntos desde donde estaba hasta donde ha quedado tras la fusión. */
  private dibujarRastro(ctx: CanvasRenderingContext2D, vista: Vista, objeto: Objeto, tono: string): void {
    const centro: Punto = objeto.forma === 'nota' ? [NOTA.ancho / 2, NOTA.alto / 2] : [objeto.puntos[0] ?? 0, objeto.puntos[1] ?? 0];
    const [x, y] = vista.rastro!;
    ctx.save();
    ctx.globalAlpha = vista.brillo;
    ctx.strokeStyle = tono;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.setLineDash([1, 10]);
    ctx.beginPath();
    ctx.moveTo(x + centro[0], y + centro[1]);
    ctx.lineTo(vista.x + centro[0], vista.y + centro[1]);
    ctx.stroke();
    if (objeto.forma === 'nota') {
      ctx.beginPath();
      ctx.roundRect(x, y, NOTA.ancho, NOTA.alto, 20);
      ctx.stroke();
    }
    ctx.restore();
  }

  private dibujarSeleccion(): void {
    const objeto = this.seleccion ? this.replica.documento.objetos.get(this.seleccion) : undefined;
    const vista = objeto && this.vistas.get(objeto.id);
    if (!objeto || !vista || !esVisible(objeto)) return;
    const caja = cajaDe(objeto);
    const ctx = this.viva;
    ctx.save();
    ctx.strokeStyle = TONOS.hueso;
    ctx.lineWidth = (2 * this.densidad) / this.escala;
    ctx.beginPath();
    ctx.roundRect(vista.x + caja.x - 8, vista.y + caja.y - 8, caja.ancho + 16, caja.alto + 16, 26);
    ctx.stroke();
    ctx.restore();
  }

  private dibujarCursores(ahora: number, paso: number): void {
    const ctx = this.viva;
    // Los cursores no se escalan: se leen igual en una pizarra grande que en el móvil.
    const px = this.densidad;
    for (const [persona, cursor] of this.cursores) {
      const edad = ahora - cursor.visto;
      if (edad > VIDA_CURSOR) {
        this.cursores.delete(persona);
        continue;
      }
      const tiron = sinMovimiento ? 1 : 1 - Math.exp(-paso * 16);
      cursor.x += (cursor.haciaX - cursor.x) * tiron;
      cursor.y += (cursor.haciaY - cursor.y) * tiron;
      ctx.save();
      ctx.setTransform(px, 0, 0, px, cursor.x * this.escala, cursor.y * this.escala);
      ctx.globalAlpha = Math.min(1, (VIDA_CURSOR - edad) / 500);
      ctx.fillStyle = TONOS[persona === 'ana' ? 'cobre' : 'petroleo'];
      ctx.strokeStyle = '#04070a';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(4.5, 17);
      ctx.lineTo(8.5, 10);
      ctx.lineTo(16, 8);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.font = `600 14px ${LETRA}`;
      const ancho = ctx.measureText(NOMBRE[persona]).width + 18;
      // Cerca del borde, el nombre se pone al otro lado para que no se corte.
      const izquierda = cursor.x * this.escala / px + 14 + ancho > this.marco.clientWidth;
      const x = izquierda ? -ancho - 4 : 14;
      const y = cursor.y * this.escala / px + 44 > this.marco.clientHeight ? -30 : 16;
      ctx.beginPath();
      ctx.roundRect(x, y, ancho, 25, 12.5);
      ctx.fill();
      ctx.fillStyle = TINTA_OSCURA;
      ctx.textBaseline = 'middle';
      ctx.fillText(NOMBRE[persona], x + 9, y + 13);
      ctx.restore();
    }
  }
}

function vistaAlDia(objeto: Objeto): Vista {
  const [x, y] = objeto.registros.posicion.valor;
  return { puntos: objeto.puntos.length / 3, x, y, opacidad: esVisible(objeto) ? 1 : 0, brillo: 0, desde: 0, reposo: 0, rastro: null };
}

/** Rectángulo que ocupa un objeto, relativo a su posición. */
export function cajaDe(objeto: Objeto): { x: number; y: number; ancho: number; alto: number } {
  if (objeto.forma === 'nota') return { x: 0, y: 0, ...NOTA };
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < objeto.puntos.length; i += 3) {
    const [x, y] = [objeto.puntos[i]!, objeto.puntos[i + 1]!];
    [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x), Math.max(y2, y)];
  }
  return x1 === Infinity ? { x: 0, y: 0, ancho: 0, alto: 0 } : { x: x1, y: y1, ancho: x2 - x1, alto: y2 - y1 };
}

function partirLineas(ctx: CanvasRenderingContext2D, texto: string, ancho: number, caben: number): string[] {
  const cabe = (t: string) => ctx.measureText(t).width <= ancho;
  const lineas: string[] = [''];
  for (const palabra of texto.split(/\s+/)) {
    const junta = lineas.at(-1) ? `${lineas.at(-1)} ${palabra}` : palabra;
    if (cabe(junta)) lineas[lineas.length - 1] = junta;
    else {
      // Una palabra más ancha que la nota se parte por letras.
      if (lineas.at(-1)) lineas.push('');
      for (const letra of palabra) {
        if (!cabe(lineas.at(-1)! + letra)) lineas.push('');
        lineas[lineas.length - 1] += letra;
      }
    }
  }
  if (lineas.length <= caben) return lineas;
  const visibles = lineas.slice(0, caben);
  let final = visibles[caben - 1]!;
  while (final && !cabe(`${final}…`)) final = final.slice(0, -1);
  visibles[caben - 1] = `${final.trimEnd()}…`;
  return visibles;
}
