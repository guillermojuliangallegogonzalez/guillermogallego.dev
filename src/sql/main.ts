import { el, iniciarPagina, sinMovimiento } from '../comun/pagina';
import { CONSULTAS } from './consultas';
import { crearBaseDeEjemplo } from './datos';
import { comparar, MAXIMO_PASOS, type DefinicionIndice } from './medicion';
import type { Resultado } from './motor/base-datos';
import { ErrorSql, situar } from './motor/errores';
import { recorrerPlan, type Nodo, type NodoAcceso, type NodoIndice } from './motor/plan';
import { VistaArbol } from './vista/arbol';
import { VistaComparacion } from './vista/comparacion';
import { conDecimal, contar, crear, plural } from './vista/comun';
import { Editor } from './vista/editor';
import { MapaPaginas } from './vista/mapa';
import { pintarPasos } from './vista/pasos';
import { pintarPlan } from './vista/plan';
import { pintarEsquema, pintarResultado } from './vista/resultado';

iniciarPagina();

let bd = crearBaseDeEjemplo();
/** Índices que han existido en esta sesión, para poder volver a poner los quitados. */
let conocidos = new Map<string, DefinicionIndice>();
let ultimoSelect = CONSULTAS[0]!.sql;

const fallo = el('#fallo');
const estado = el('#estado');
const pasos = el('#pasos');
const repetir = el<HTMLButtonElement>('#repetir');
const lienzoArbol = el<HTMLCanvasElement>('#lienzo-arbol');
const lienzoTabla = el<HTMLCanvasElement>('#lienzo-tabla');

const editor = new Editor(el<HTMLTextAreaElement>('#sql'), el('#copia'), () => marcarEjemplo(), () => lanzar(editor.texto));
const vistaArbol = new VistaArbol(lienzoArbol, sinMovimiento);
const vistaTabla = new MapaPaginas(lienzoTabla, sinMovimiento);
const vistaComparacion = new VistaComparacion(el('#comparacion'), sinMovimiento, ({ indice, estado: situacion }) => {
  const { nombre, tabla, columna } = indice;
  bd.ejecutar(situacion === 'quitado' ? `CREATE INDEX ${nombre} ON ${tabla} (${columna})` : `DROP INDEX ${nombre}`);
  editor.texto = ultimoSelect;
  marcarEjemplo();
  lanzar(ultimoSelect);
});

// ---------- Ejecución ----------

function lanzar(sql: string): void {
  let resultado: Resultado;
  const inicio = performance.now();
  try {
    resultado = bd.ejecutar(sql, { maximoPasos: MAXIMO_PASOS });
  } catch (error) {
    if (!(error instanceof ErrorSql)) throw error;
    mostrarFallo(sql, error);
    return;
  }
  const duracion = performance.now() - inicio;
  fallo.hidden = true;
  editor.pintar();

  const { mensaje, clase, paginas, plan } = resultado;
  const tiempo = duracion < 0.1 ? 'menos de 0,1 ms' : `${conDecimal(duracion)} ms`;
  estado.textContent = clase === 'filas' || (clase === 'cambio' && plan)
    ? `${mensaje} en ${tiempo}, leyendo ${plural(paginas.total, 'página', 'páginas')}.`
    : `${mensaje}.`;
  pintarResultado(el('#resultado'), resultado);
  actualizarIndices();

  if (clase === 'filas') {
    ultimoSelect = sql;
    mostrarConsulta(resultado);
  } else if (plan) {
    vistaComparacion.ocultar();
    mostrarPlan(plan, clase !== 'explicacion');
  } else {
    // Un INSERT o un cambio de esquema no tienen plan: se repite la última consulta para ver qué ha cambiado en ella.
    try {
      mostrarConsulta(bd.ejecutar(ultimoSelect, { maximoPasos: MAXIMO_PASOS }));
    } catch {
      el('#recorrido').hidden = el('#plan').hidden = true;
      vistaComparacion.ocultar();
    }
  }
}

function mostrarFallo(sql: string, { message, tramo }: ErrorSql): void {
  editor.pintar(tramo);
  const { linea, columna } = situar(sql, tramo?.inicio ?? 0);
  fallo.textContent = tramo ? `Línea ${linea}, columna ${columna}. ${message}` : message;
  fallo.hidden = false;
  estado.textContent = 'La consulta no se ha ejecutado. Debajo sigue el resultado anterior.';
}

function actualizarIndices(): void {
  for (const tabla of bd.tablas.values()) {
    for (const { nombre, columna, primario } of tabla.indices.values()) {
      if (!primario) conocidos.set(nombre, { nombre, tabla: tabla.nombre, columna: tabla.columnas[columna]!.nombre });
    }
  }
  pintarEsquema(el('#tablas'), bd);
}

function indicesQuitados(): DefinicionIndice[] {
  return [...conocidos.values()].filter(({ nombre, tabla, columna }) => {
    const destino = bd.tablas.get(tabla);
    return destino !== undefined && !destino.indices.has(nombre) && destino.columnas.some((c) => c.nombre === columna);
  });
}

// ---------- Plan, árbol y comparación ----------

function mostrarConsulta(resultado: Resultado): void {
  mostrarPlan(resultado.plan!, true);
  try {
    const comparacion = comparar(bd, ultimoSelect, resultado, indicesQuitados());
    if (comparacion) vistaComparacion.mostrar(bd, comparacion);
    else vistaComparacion.ocultar();
  } catch (error) {
    // Sin el índice, la misma consulta puede pasarse del límite de trabajo.
    if (!(error instanceof ErrorSql)) throw error;
    vistaComparacion.ocultar();
  }
}

function mostrarPlan(plan: Nodo, ejecutado: boolean): void {
  el('#recorrido').hidden = el('#plan').hidden = false;
  pintarPlan(el('#nodos'), plan, ejecutado, (nodo) => {
    mostrarArbol(nodo);
    const titulo = el('#titulo-recorrido');
    titulo.focus({ preventScroll: true });
    titulo.scrollIntoView({ behavior: sinMovimiento ? 'auto' : 'smooth', block: 'start' });
  });

  const accesos = recorrerPlan(plan).filter((n): n is NodoAcceso => n.tipo === 'tabla' || n.tipo === 'indice');
  const indices = accesos.filter((n) => n.tipo === 'indice');
  const indice = indices.find((n) => !n.indice.primario) ?? indices[0];
  if (!ejecutado) mostrarSinEjecutar(indice ?? accesos[0]!);
  else if (indice) mostrarArbol(indice);
  else mostrarTabla(accesos.reduce((a, b) => (b.medida.paginasTabla > a.medida.paginasTabla ? b : a)));
}

function mostrarArbol(nodo: NodoIndice): void {
  const { indice, medida, tabla } = nodo;
  const [primero] = medida.recorridos;
  prepararRecorrido('arbol', `Camino por el índice ${indice.nombre}`);
  repetir.hidden = !primero || sinMovimiento;
  if (!primero) {
    contarRecorrido('El índice está en el plan, pero no ha hecho falta bajar por él: ningún valor podía cumplir la condición.');
    pasos.replaceChildren();
    vistaArbol.mostrar(indice.arbol, [], () => {});
    return;
  }
  const delIndice = `Con ${plural(medida.paginasIndice, 'página', 'páginas')} del índice`;
  const lectura = medida.examinadas === 0
    ? `${delIndice} comprueba que ninguna fila de ${tabla.nombre} tiene ese valor.`
    : `${delIndice} localiza ${plural(medida.examinadas, 'fila', 'filas')} entre ${contar(indice.arbol.entradas)} y después abre ${plural(medida.paginasTabla, 'página', 'páginas')} de ${tabla.nombre}.`;
  const dibujados = medida.recorridos.length;
  const varias = medida.busquedas === 1 ? ''
    : ` Baja ${contar(medida.busquedas)} veces, una por cada valor; ${dibujados < medida.busquedas ? `se dibujan las ${dibujados} primeras` : 'están todas dibujadas'} y debajo se detalla la primera.`;
  contarRecorrido(lectura + varias);
  pintarPasos(pasos, primero);
  vistaArbol.mostrar(indice.arbol, medida.recorridos, (nivel) => {
    [...pasos.children].forEach((paso, i) => paso.classList.toggle('alcanzado', i <= nivel));
  });
}

function mostrarTabla({ tabla, medida }: NodoAcceso): void {
  const total = tabla.almacen.totalPaginas;
  prepararRecorrido('tabla', `Lectura de la tabla ${tabla.nombre}`);
  contarRecorrido(total === 0 ? `La tabla ${tabla.nombre} está vacía: no hay páginas que leer.`
    : medida.tocadas.size === total ? `Esta consulta no pasa por ningún índice: el motor abre las ${contar(total)} páginas de ${tabla.nombre} y mira sus filas una a una. Cada celda es una página.`
    : `El motor lee ${contar(medida.tocadas.size)} de las ${contar(total)} páginas de ${tabla.nombre} y se para. Cada celda es una página.`);
  vistaTabla.mostrar(total, medida.tocadas, `Páginas de ${tabla.nombre}: ${contar(medida.tocadas.size)} leídas de ${contar(total)}.`);
}

function mostrarSinEjecutar(nodo: NodoAcceso): void {
  const texto = 'EXPLAIN calcula el plan sin leer ninguna página. Quita la palabra EXPLAIN para ver el recorrido.';
  if (nodo.tipo === 'indice') {
    prepararRecorrido('arbol', `Índice elegido: ${nodo.indice.nombre}`);
    vistaArbol.mostrar(nodo.indice.arbol, [], () => {});
  } else {
    prepararRecorrido('tabla', `Tabla elegida: ${nodo.tabla.nombre}`);
    vistaTabla.mostrar(nodo.tabla.almacen.totalPaginas, new Set(), `Páginas de ${nodo.tabla.nombre}, ninguna leída.`);
  }
  contarRecorrido(texto);
}

function prepararRecorrido(modo: 'arbol' | 'tabla', titulo: string): void {
  el('#titulo-recorrido').textContent = titulo;
  lienzoArbol.hidden = modo !== 'arbol';
  lienzoTabla.hidden = modo !== 'tabla';
  repetir.hidden = true;
  pasos.replaceChildren();
}

function contarRecorrido(texto: string): void {
  el('#texto-recorrido').textContent = texto;
}

// ---------- Controles ----------

const botones = CONSULTAS.map(({ nombre, sql }) => {
  const boton = crear('button', { type: 'button', 'aria-pressed': 'false' }, nombre);
  boton.addEventListener('click', () => {
    editor.texto = sql;
    marcarEjemplo();
    lanzar(sql);
  });
  return boton;
});

function marcarEjemplo(): void {
  botones.forEach((boton, i) => boton.setAttribute('aria-pressed', String(editor.texto === CONSULTAS[i]!.sql)));
}

el('#ejemplos').append(...botones);
el('#formulario').addEventListener('submit', (evento) => {
  evento.preventDefault();
  lanzar(editor.texto);
});
repetir.addEventListener('click', () => vistaArbol.repetir());
el('#restaurar').addEventListener('click', () => {
  bd = crearBaseDeEjemplo();
  conocidos = new Map();
  editor.texto = CONSULTAS[0]!.sql;
  marcarEjemplo();
  lanzar(editor.texto);
});
el('#atajo').textContent = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘ Intro' : 'Ctrl + Intro';

editor.texto = CONSULTAS[0]!.sql;
marcarEjemplo();
lanzar(editor.texto);
