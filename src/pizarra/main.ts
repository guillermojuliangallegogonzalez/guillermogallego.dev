import { el, iniciarPagina } from '../comun/pagina';
import { idDe, type Operacion } from './crdt/operaciones';
import { mismaVersion } from './crdt/version';
import { representar } from './ejemplo';
import { Hilo } from './hilo';
import { describir, LineaTiempo } from './linea-tiempo';
import { NOMBRE, otraPersona, type Persona } from './paleta';
import type { Condiciones } from './red/red-simulada';
import { Sesion } from './sesion';
import { Tablero } from './tablero';

const PERSONAS: readonly Persona[] = ['ana', 'leo'];

iniciarPagina();

const estado = el('#estado');
const voz = el('#voz');
const union = el('#union');
const listaOps = el('#lista-operaciones');
const detalleOps = el<HTMLDetailsElement>('#detalle-operaciones');
const botonEjemplo = el<HTMLButtonElement>('#ver-ejemplo');
const linea = new LineaTiempo(el('#linea'));
const plantilla = el<HTMLTemplateElement>('#plantilla-tablero');

const contar = (texto: string): void => { estado.textContent = texto; };
const decir = (texto: string): void => { voz.textContent = texto; };

let sesion: Sesion | null = null;
let ejemplo: AbortController | null = null;
/** Hay una bifurcación abierta en la línea temporal. */
let separadas = false;
/** Hasta esta hora, lo que llega se enseña como parte de una fusión. */
let finFusion = 0;
let repasoPedido = false;

const tableros = Object.fromEntries(PERSONAS.map((persona) => {
  const tablero = new Tablero(persona, plantilla, {
    presencia: (cursor, arrastre) => sesion?.contarPresencia(persona, cursor, arrastre),
    decir,
  });
  el(`#hueco-${persona}`).replaceWith(tablero.raiz);
  el('.corte', tablero.raiz).addEventListener('click', () => {
    detenerEjemplo();
    if (!sesion) return;
    if (sesion.conectada(persona)) sesion.cortar(persona);
    else sesion.restablecer(persona);
  });
  return [persona, tablero];
})) as Record<Persona, Tablero>;

const abierta = await Sesion.abrir({
  alAbrir() {
    // La primera vez avisa antes de que `abrir` devuelva la sesión; se completa más abajo.
    if (sesion) estrenarDocumento(sesion);
  },
  alCambiar(persona, ops, via) {
    const llegada = via === 'propia' ? 'propia' : performance.now() < finFusion ? 'fusion' : 'en directo';
    tableros[persona].cambiar(ops, llegada);
    if (via !== 'red') linea.registrar(ops, separadas);
    pedirRepaso();
  },
  alVer: (persona, presencia) => tableros[persona].ver(presencia),
  alConectar(persona, conectada) {
    if (!sesion) return;
    if (conectada) empezarFusion(persona);
    else {
      if (!separadas) linea.separar();
      separadas = true;
      tableros[otraPersona(persona)].pintor.mostrarCursor(persona, null);
      tableros[persona].pintor.mostrarCursor(otraPersona(persona), null);
    }
    if (!ejemplo) {
      contar(conectada
        ? `${NOMBRE[persona]} vuelve a tener conexión.`
        : `${NOMBRE[persona]} se queda sin conexión. Sigue dibujando: los cambios se guardan en su pizarra.`);
    }
    hilo.pedir();
    pedirRepaso();
  },
});
sesion = abierta;
const hilo = new Hilo(el<HTMLCanvasElement>('#hilo'), abierta.red);
estrenarDocumento(abierta);
prepararControles(abierta);
if (!abierta.guarda) el('#guardado').textContent = 'Este navegador no deja guardar, así que el dibujo se perderá al cerrar la pestaña.';

function estrenarDocumento(s: Sesion): void {
  detenerEjemplo();
  for (const persona of PERSONAS) tableros[persona].usar(s.replica(persona));
  separadas = PERSONAS.some((p) => !s.conectada(p));
  finFusion = 0;
  linea.reiniciar(s.replica('ana'), s.replica('leo'), separadas);
  pedirRepaso();
}

function empezarFusion(persona: Persona): void {
  if (PERSONAS.some((p) => !sesion!.conectada(p))) return;
  const { latencia, variacion } = sesion!.red.condiciones;
  finFusion = performance.now() + 2500 + 4 * (latencia + variacion);
  for (const p of [persona, otraPersona(persona)]) {
    const { classList } = tableros[p].raiz;
    classList.remove('fundiendo');
    void tableros[p].raiz.offsetWidth; // Reinicia la animación si ya se había usado.
    classList.add('fundiendo');
  }
}

// --- Indicadores -------------------------------------------------------------

/** Agrupa en un solo repaso todo lo que cambie en el mismo fotograma. */
function pedirRepaso(): void {
  if (repasoPedido) return;
  repasoPedido = true;
  requestAnimationFrame(() => {
    repasoPedido = false;
    if (sesion) repasar(sesion);
  });
}

function repasar(s: Sesion): void {
  const hayCorte = PERSONAS.some((p) => !s.conectada(p));
  const iguales = sonIguales(s);
  if (separadas && !hayCorte && iguales) {
    separadas = false;
    linea.unir();
  }
  for (const persona of PERSONAS) {
    const { raiz } = tableros[persona];
    const conectada = s.conectada(persona);
    /*
     * La página ve las dos réplicas, así que compara sus vectores de versión directamente.
     * En una red real se compararía con lo último que el otro lado hubiera dicho que tiene.
     */
    const pendientes = hayCorte ? contarCambios(s.replica(persona).faltantes(s.replica(otraPersona(persona)).version)) : 0;
    raiz.classList.toggle('cortada', !conectada);
    el('.conexion', raiz).textContent = pendientes > 0
      ? `${pendientes} ${pendientes === 1 ? 'cambio' : 'cambios'} por enviar`
      : conectada ? 'En línea' : 'Nada por enviar';
    el('.sin-red', raiz).hidden = conectada;
    const boton = el('.corte', raiz);
    boton.textContent = conectada ? 'Cortar conexión' : 'Volver a conectar';
    boton.setAttribute('aria-label', `${boton.textContent}: ${NOMBRE[persona]}`);
    boton.classList.toggle('suave', conectada);
    el(`#huella-${persona}`).textContent = s.replica(persona).documento.huella();
  }
  union.dataset.estado = iguales ? 'iguales' : hayCorte ? 'separadas' : 'poniendose';
  el('#union-texto').textContent = iguales
    ? 'Las dos huellas coinciden'
    : hayCorte ? 'Huellas distintas: falta fusionar' : 'Poniéndose al día…';
  if (detalleOps.open) listarOperaciones(s);
}

function sonIguales(s: Sesion): boolean {
  const [ana, leo] = [s.replica('ana'), s.replica('leo')];
  return mismaVersion(ana.version, leo.version) && ana.documento.huella() === leo.documento.huella();
}

/** Cuenta lo que una persona llamaría cambios: un trazo es uno, aunque sean muchas operaciones. */
function contarCambios(ops: readonly Operacion[]): number {
  return new Set(ops.map((op) => (op.tipo === 'puntos' ? op.objeto : idDe(op)))).size;
}

function listarOperaciones(s: Sesion): void {
  const [ana, leo] = [s.replica('ana'), s.replica('leo')];
  const todas = [...leo.faltantes({}), ...ana.faltantes(leo.version)].sort((a, b) => b.reloj - a.reloj).slice(0, 14);
  listaOps.replaceChildren(...todas.map((op) => {
    const fila = document.createElement('tr');
    const enAmbas = (ana.version[op.replica] ?? 0) >= op.sec && (leo.version[op.replica] ?? 0) >= op.sec;
    for (const texto of [String(op.reloj), idDe(op), describir(op), enAmbas ? 'En las dos' : 'Solo en una']) {
      const celda = document.createElement('td');
      celda.textContent = texto;
      fila.append(celda);
    }
    return fila;
  }));
}

// --- Controles ---------------------------------------------------------------

function detenerEjemplo(): void {
  ejemplo?.abort(new DOMException('Ejemplo detenido', 'AbortError'));
}

async function verEjemplo(s: Sesion): Promise<void> {
  const control = new AbortController();
  ejemplo = control;
  botonEjemplo.textContent = 'Parar el ejemplo';
  try {
    await representar({ sesion: s, tableros, contar, iguales: () => sonIguales(s) }, control.signal);
  } catch (error) {
    if (!control.signal.aborted) throw error;
    contar('Ejemplo detenido. Puedes seguir dibujando tú.');
  } finally {
    ejemplo = null;
    botonEjemplo.textContent = 'Ver un ejemplo';
  }
}

function prepararControles(s: Sesion): void {
  botonEjemplo.disabled = false;
  botonEjemplo.addEventListener('click', () => {
    if (!ejemplo) {
      void verEjemplo(s);
      return;
    }
    detenerEjemplo();
    for (const persona of PERSONAS) s.restablecer(persona);
  });
  for (const boton of document.querySelectorAll<HTMLButtonElement>('[data-empezar]')) {
    const rotulo = boton.textContent;
    let vuelta: number | undefined;
    const calmar = () => {
      clearTimeout(vuelta);
      vuelta = undefined;
      boton.textContent = rotulo;
    };
    boton.addEventListener('click', async () => {
      // Se pierde todo lo dibujado, así que hace falta pulsar dos veces.
      if (vuelta === undefined) {
        boton.textContent = 'Pulsa otra vez para borrar todo';
        vuelta = window.setTimeout(calmar, 4000);
        return;
      }
      calmar();
      detenerEjemplo();
      const con = boton.dataset.empezar as 'dibujo' | 'blanco';
      await s.empezarDeCero(con);
      contar(con === 'blanco' ? 'Pizarra en blanco. Se ha borrado lo que había guardado.' : 'Has vuelto al dibujo inicial.');
    });
  }
  detalleOps.addEventListener('toggle', () => pedirRepaso());

  const { condiciones, cuentas } = s.red;
  for (const control of document.querySelectorAll<HTMLInputElement>('[data-condicion]')) {
    const cual = control.dataset.condicion as keyof Condiciones;
    const esTiempo = cual === 'latencia' || cual === 'variacion';
    const salida = el<HTMLOutputElement>(`output[for="${control.id}"]`);
    const mostrar = () => { salida.textContent = esTiempo ? `${control.value} ms` : `${control.value} %`; };
    control.value = String(Math.round(esTiempo ? condiciones[cual] : condiciones[cual] * 100));
    mostrar();
    control.addEventListener('input', () => {
      condiciones[cual] = esTiempo ? control.valueAsNumber : control.valueAsNumber / 100;
      mostrar();
    });
  }
  const trafico = el('#trafico');
  const detalleRed = el<HTMLDetailsElement>('#detalle-red');
  const numero = new Intl.NumberFormat('es-ES');
  setInterval(() => {
    if (!detalleRed.open) return;
    trafico.textContent = `Mensajes enviados: ${numero.format(cuentas.enviados)}. `
      + `Perdidos: ${numero.format(cuentas.perdidos)}. Repetidos: ${numero.format(cuentas.duplicados)}.`;
  }, 500);
}
