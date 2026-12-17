import type {
  Agregado, DefinicionColumna, Expresion, NombreAgregado, Nombre, OperadorAritmetico, OperadorComparacion,
  Orden, Seleccion, Select, Sentencia, TablaCitada,
} from './ast';
import { ErrorSql, sugerencia, type Tramo } from './errores';
import { trocear, type Ficha } from './lexico';
import type { Tipo } from './valores';

const AGREGADOS = new Set<string>(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX']);
const COMPARADORES = new Set(['=', '<>', '<', '<=', '>', '>=']);
const TIPOS: Record<string, Tipo> = {
  integer: 'INTEGER', int: 'INTEGER', real: 'REAL', text: 'TEXT', boolean: 'BOOLEAN',
};
const INICIOS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'DROP', 'EXPLAIN'];
const CLAUSULAS = ['FROM', 'WHERE', 'JOIN', 'LIMIT'];
/** Paréntesis y NOT anidados permitidos antes de cortar, para no agotar la pila. */
const PROFUNDIDAD_MAXIMA = 200;

/** Convierte el texto de una sentencia en su árbol sintáctico. */
export function analizar(sql: string): Sentencia {
  return new Analizador(sql).sentenciaCompleta();
}

/**
 * Descenso recursivo: un método por regla de la gramática. La precedencia sale
 * de quién llama a quién: OR → AND → NOT → comparación → suma → producto → signo.
 */
class Analizador {
  private readonly fichas: Ficha[];
  private i = 0;
  private profundidad = 0;

  constructor(private readonly sql: string) {
    this.fichas = trocear(sql);
  }

  sentenciaCompleta(): Sentencia {
    const sentencia = this.sentencia();
    this.siSigno(';');
    if (this.actual.tipo !== 'fin') throw this.inesperado('el final de la consulta');
    return sentencia;
  }

  private sentencia(): Sentencia {
    if (this.siPalabra('EXPLAIN')) {
      const ficha = this.actual;
      const sentencia = this.sentencia();
      if (sentencia.clase !== 'select' && sentencia.clase !== 'update' && sentencia.clase !== 'delete') {
        throw new ErrorSql('EXPLAIN solo admite SELECT, UPDATE o DELETE.', ficha);
      }
      return { clase: 'explain', sentencia };
    }
    if (this.esPalabra('SELECT')) return this.select();
    if (this.siPalabra('INSERT')) return this.insert();
    if (this.siPalabra('UPDATE')) return this.update();
    if (this.siPalabra('DELETE')) {
      this.palabra('FROM');
      return { clase: 'delete', tabla: this.nombre('el nombre de la tabla'), donde: this.donde() };
    }
    if (this.siPalabra('CREATE')) return this.create();
    if (this.siPalabra('DROP')) {
      if (this.siPalabra('INDEX')) return { clase: 'dropIndex', indice: this.nombre('el nombre del índice') };
      if (this.siPalabra('TABLE')) return { clase: 'dropTable', tabla: this.nombre('el nombre de la tabla') };
      throw this.inesperado('INDEX o TABLE');
    }
    if (this.actual.tipo === 'fin') throw new ErrorSql('La consulta está vacía.', this.actual);
    throw this.inesperado('SELECT, INSERT, UPDATE, DELETE, CREATE, DROP o EXPLAIN', INICIOS);
  }

  // ---------- SELECT ----------

  private select(): Select {
    this.palabra('SELECT');
    const distintos = this.siPalabra('DISTINCT');
    const seleccion = this.lista(() => this.elementoSeleccion());
    this.palabra('FROM');
    const tablas = [this.tablaCitada()];
    const uniones: Expresion[] = [];
    for (;;) {
      this.rechazarUnionExterna();
      const interna = this.siPalabra('INNER');
      if (!interna && !this.esPalabra('JOIN')) break;
      this.palabra('JOIN');
      tablas.push(this.tablaCitada());
      this.palabra('ON');
      uniones.push(this.expresion());
    }
    if (this.esSigno(',')) throw new ErrorSql('Para unir tablas usa JOIN … ON en lugar de la coma.', this.actual);

    const donde = this.donde();
    let grupos: Expresion[] = [];
    if (this.siPalabra('GROUP')) {
      this.palabra('BY');
      grupos = this.lista(() => this.expresion());
    }
    const teniendo = this.siPalabra('HAVING') ? this.expresion() : null;
    let orden: Orden[] = [];
    if (this.siPalabra('ORDER')) {
      this.palabra('BY');
      orden = this.lista(() => {
        const expresion = this.expresion();
        const descendente = this.siPalabra('DESC');
        if (!descendente) this.siPalabra('ASC');
        return { expresion, descendente };
      });
    }
    const limite = this.siPalabra('LIMIT') ? this.enteroNatural('LIMIT') : null;
    const salto = this.siPalabra('OFFSET') ? this.enteroNatural('OFFSET') : 0;
    return { clase: 'select', distintos, seleccion, tablas, uniones, donde, grupos, teniendo, orden, limite, salto };
  }

  private rechazarUnionExterna(): void {
    const { tipo, valor } = this.actual;
    if (tipo === 'palabra' && ['LEFT', 'RIGHT', 'FULL', 'CROSS', 'UNION'].includes(valor)) {
      throw new ErrorSql(`Este motor no tiene ${valor}${valor === 'UNION' ? '' : ' JOIN'}: solo une tablas con INNER JOIN … ON.`, this.actual);
    }
  }

  private elementoSeleccion(): Seleccion {
    const inicio = this.actual;
    if (this.siSigno('*')) return { clase: 'todo', tabla: null, tramo: inicio };
    if (inicio.tipo === 'nombre' && this.mirar(1).valor === '.' && this.mirar(2).valor === '*') {
      const tabla = this.nombre('una tabla');
      this.i += 2;
      return { clase: 'todo', tabla, tramo: this.desde(inicio) };
    }
    return { clase: 'expresion', expresion: this.expresion(), alias: this.alias() };
  }

  private tablaCitada(): TablaCitada {
    const nombre = this.nombre('el nombre de una tabla');
    return { nombre, alias: this.alias() ?? nombre.texto };
  }

  private alias(): string | null {
    if (this.siPalabra('AS')) return this.nombre('un alias').texto;
    if (this.actual.tipo !== 'nombre') return null;
    this.rechazarErrata();
    return this.nombre('un alias').texto;
  }

  /** En «SELECT a FORM t», FORM parece un alias. Si detrás viene algo que no encaja, es una errata. */
  private rechazarErrata(): void {
    const { tipo, valor } = this.mirar(1);
    const encaja = tipo === 'palabra' || tipo === 'fin' || (tipo === 'signo' && [',', ';'].includes(valor));
    if (!encaja && sugerencia(this.actual.valor.toUpperCase(), CLAUSULAS)) throw this.inesperado('otra parte de la consulta', CLAUSULAS);
  }

  private donde(): Expresion | null {
    return this.siPalabra('WHERE') ? this.expresion() : null;
  }

  // ---------- Cambios de datos y de esquema ----------

  private insert(): Sentencia {
    this.palabra('INTO');
    const tabla = this.nombre('el nombre de la tabla');
    let columnas: Nombre[] | null = null;
    if (this.siSigno('(')) {
      columnas = this.lista(() => this.nombre('el nombre de una columna'));
      this.signo(')');
    }
    this.palabra('VALUES');
    const filas = this.lista(() => {
      const inicio = this.actual;
      this.signo('(');
      const valores = this.lista(() => this.expresion());
      this.signo(')');
      return { valores, tramo: this.desde(inicio) };
    });
    return { clase: 'insert', tabla, columnas, filas };
  }

  private update(): Sentencia {
    const tabla = this.nombre('el nombre de la tabla');
    this.palabra('SET');
    const cambios = this.lista(() => {
      const columna = this.nombre('el nombre de una columna');
      this.signo('=');
      return { columna, valor: this.expresion() };
    });
    return { clase: 'update', tabla, cambios, donde: this.donde() };
  }

  private create(): Sentencia {
    if (this.siPalabra('INDEX')) {
      const indice = this.nombre('el nombre del índice');
      this.palabra('ON');
      const tabla = this.nombre('el nombre de la tabla');
      this.signo('(');
      const columna = this.nombre('el nombre de una columna');
      if (this.esSigno(',')) throw new ErrorSql('Los índices de este motor son de una sola columna.', this.actual);
      this.signo(')');
      return { clase: 'createIndex', indice, tabla, columna };
    }
    if (!this.siPalabra('TABLE')) throw this.inesperado('TABLE o INDEX');
    const tabla = this.nombre('el nombre de la tabla');
    this.signo('(');
    const columnas = this.lista(() => this.definicionColumna());
    this.signo(')');
    return { clase: 'createTable', tabla, columnas };
  }

  private definicionColumna(): DefinicionColumna {
    const nombre = this.nombre('el nombre de una columna');
    const ficha = this.actual;
    const tipo = ficha.tipo === 'nombre' ? TIPOS[ficha.valor] : undefined;
    if (!tipo) throw this.inesperado('un tipo: INTEGER, REAL, TEXT o BOOLEAN', Object.keys(TIPOS));
    this.i++;
    let obligatoria = false;
    let clavePrimaria = false;
    for (;;) {
      if (this.siPalabra('PRIMARY')) {
        this.palabra('KEY');
        clavePrimaria = obligatoria = true;
      } else if (this.siPalabra('NOT')) {
        this.palabra('NULL');
        obligatoria = true;
      } else return { nombre, tipo, obligatoria, clavePrimaria };
    }
  }

  // ---------- Expresiones, de menor a mayor precedencia ----------

  private expresion(): Expresion {
    return this.anidar(() => {
      const inicio = this.actual;
      let izquierda = this.conjuncion();
      while (this.siPalabra('OR')) {
        izquierda = { clase: 'logica', operador: 'OR', izquierda, derecha: this.conjuncion(), tramo: this.desde(inicio) };
      }
      return izquierda;
    });
  }

  private conjuncion(): Expresion {
    const inicio = this.actual;
    let izquierda = this.negacion();
    while (this.siPalabra('AND')) {
      izquierda = { clase: 'logica', operador: 'AND', izquierda, derecha: this.negacion(), tramo: this.desde(inicio) };
    }
    return izquierda;
  }

  private negacion(): Expresion {
    const inicio = this.actual;
    if (!this.siPalabra('NOT')) return this.predicado();
    const operando = this.anidar(() => this.negacion());
    return { clase: 'no', operando, tramo: this.desde(inicio) };
  }

  private predicado(): Expresion {
    const inicio = this.actual;
    const operando = this.suma();
    const ficha = this.actual;
    if (ficha.tipo === 'signo' && COMPARADORES.has(ficha.valor)) {
      this.i++;
      const derecha = this.suma();
      if (this.actual.tipo === 'signo' && COMPARADORES.has(this.actual.valor)) {
        throw new ErrorSql('No se pueden encadenar comparaciones: únelas con AND.', this.actual);
      }
      return {
        clase: 'comparacion', operador: ficha.valor as OperadorComparacion,
        izquierda: operando, derecha, tramo: this.desde(inicio),
      };
    }
    if (this.siPalabra('IS')) {
      const negado = this.siPalabra('NOT');
      this.palabra('NULL');
      return this.quizaNegado({ clase: 'esNulo', operando, tramo: this.desde(inicio) }, negado);
    }
    const negado = this.siPalabra('NOT');
    if (this.siPalabra('BETWEEN')) {
      const desde = this.suma();
      this.palabra('AND');
      const hasta = this.suma();
      return this.quizaNegado({ clase: 'entre', operando, desde, hasta, tramo: this.desde(inicio) }, negado);
    }
    if (this.siPalabra('IN')) {
      this.signo('(');
      if (this.esPalabra('SELECT')) throw new ErrorSql('Este motor no admite subconsultas.', this.actual);
      const lista = this.lista(() => this.expresion());
      this.signo(')');
      return this.quizaNegado({ clase: 'en', operando, lista, tramo: this.desde(inicio) }, negado);
    }
    if (this.siPalabra('LIKE')) {
      const patron = this.suma();
      return this.quizaNegado({ clase: 'como', operando, patron, tramo: this.desde(inicio) }, negado);
    }
    if (negado) throw this.inesperado('BETWEEN, IN o LIKE después de NOT');
    return operando;
  }

  private quizaNegado(expresion: Expresion, negado: boolean): Expresion {
    return negado ? { clase: 'no', operando: expresion, tramo: expresion.tramo } : expresion;
  }

  private suma(): Expresion {
    return this.binaria(['+', '-', '||'], () => this.producto());
  }

  private producto(): Expresion {
    return this.binaria(['*', '/', '%'], () => this.signoUnario());
  }

  private binaria(operadores: readonly string[], siguiente: () => Expresion): Expresion {
    const inicio = this.actual;
    let izquierda = siguiente();
    while (this.actual.tipo === 'signo' && operadores.includes(this.actual.valor)) {
      const operador = this.fichas[this.i++]!.valor as OperadorAritmetico;
      izquierda = { clase: 'aritmetica', operador, izquierda, derecha: siguiente(), tramo: this.desde(inicio) };
    }
    return izquierda;
  }

  private signoUnario(): Expresion {
    const inicio = this.actual;
    if (!this.siSigno('-')) return this.primaria();
    const operando = this.anidar(() => this.signoUnario());
    return { clase: 'menos', operando, tramo: this.desde(inicio) };
  }

  private primaria(): Expresion {
    const ficha = this.actual;
    if (ficha.tipo === 'numero' || ficha.tipo === 'texto') {
      if (ficha.tipo === 'numero' && !Number.isFinite(Number(ficha.valor))) {
        throw new ErrorSql('Ese número es demasiado grande.', ficha);
      }
      this.i++;
      return { clase: 'literal', valor: ficha.tipo === 'numero' ? Number(ficha.valor) : ficha.valor, tramo: ficha };
    }
    if (this.siPalabra('NULL')) return { clase: 'literal', valor: null, tramo: ficha };
    if (this.siPalabra('TRUE')) return { clase: 'literal', valor: true, tramo: ficha };
    if (this.siPalabra('FALSE')) return { clase: 'literal', valor: false, tramo: ficha };
    if (this.siSigno('(')) {
      if (this.esPalabra('SELECT')) throw new ErrorSql('Este motor no admite subconsultas.', this.actual);
      const dentro = this.expresion();
      this.signo(')');
      return dentro;
    }
    if (ficha.tipo !== 'nombre') throw this.inesperado('un valor, una columna o una función');
    const siguiente = this.mirar(1);
    if (siguiente.tipo === 'signo' && siguiente.valor === '(') return this.agregado();
    this.i++;
    if (!this.siSigno('.')) return { clase: 'columna', tabla: null, nombre: ficha.valor, tramo: ficha };
    const columna = this.nombre('el nombre de una columna');
    return { clase: 'columna', tabla: ficha.valor, nombre: columna.texto, tramo: this.desde(ficha) };
  }

  private agregado(): Agregado {
    const inicio = this.actual;
    const funcion = inicio.valor.toUpperCase();
    if (!AGREGADOS.has(funcion)) {
      throw new ErrorSql(`No existe la función ${funcion}. Hay COUNT, SUM, AVG, MIN y MAX.${sugerencia(funcion, AGREGADOS)}`, inicio);
    }
    this.i++;
    this.signo('(');
    let argumento: Expresion | null = null;
    let distintos = false;
    if (!(funcion === 'COUNT' && this.siSigno('*'))) {
      distintos = this.siPalabra('DISTINCT');
      argumento = this.expresion();
    }
    this.signo(')');
    return { clase: 'agregado', funcion: funcion as NombreAgregado, argumento, distintos, tramo: this.desde(inicio) };
  }

  // ---------- Utilidades de lectura ----------

  private get actual(): Ficha {
    return this.fichas[this.i]!;
  }

  private mirar(salto: number): Ficha {
    return this.fichas[Math.min(this.i + salto, this.fichas.length - 1)]!;
  }

  private esPalabra(valor: string): boolean {
    return this.actual.tipo === 'palabra' && this.actual.valor === valor;
  }

  private esSigno(valor: string): boolean {
    return this.actual.tipo === 'signo' && this.actual.valor === valor;
  }

  private siPalabra(valor: string): boolean {
    const casa = this.esPalabra(valor);
    if (casa) this.i++;
    return casa;
  }

  private siSigno(valor: string): boolean {
    const casa = this.esSigno(valor);
    if (casa) this.i++;
    return casa;
  }

  private palabra(valor: string): void {
    if (!this.siPalabra(valor)) throw this.inesperado(valor, [valor]);
  }

  private signo(valor: string): void {
    if (!this.siSigno(valor)) throw this.inesperado(`«${valor}»`);
  }

  private nombre(que: string): Nombre {
    const ficha = this.actual;
    if (ficha.tipo === 'palabra') {
      throw new ErrorSql(`Esperaba ${que}, pero ${ficha.valor} es una palabra reservada.`, ficha);
    }
    if (ficha.tipo !== 'nombre') throw this.inesperado(que);
    this.i++;
    return { texto: ficha.valor, tramo: ficha };
  }

  private enteroNatural(de: string): number {
    const ficha = this.actual;
    if (ficha.tipo !== 'numero' || !Number.isSafeInteger(Number(ficha.valor))) {
      throw this.inesperado(`un número entero después de ${de}`);
    }
    this.i++;
    return Number(ficha.valor);
  }

  private lista<T>(elemento: () => T): T[] {
    const elementos = [elemento()];
    while (this.siSigno(',')) elementos.push(elemento());
    return elementos;
  }

  private anidar<T>(regla: () => T): T {
    if (++this.profundidad > PROFUNDIDAD_MAXIMA) {
      throw new ErrorSql('La expresión tiene demasiados niveles anidados.', this.actual);
    }
    const resultado = regla();
    this.profundidad--;
    return resultado;
  }

  /** Tramo desde una ficha hasta la última consumida. */
  private desde(inicio: Tramo): Tramo {
    return { inicio: inicio.inicio, fin: this.fichas[this.i - 1]!.fin };
  }

  private inesperado(esperado: string, candidatos: readonly string[] = []): ErrorSql {
    const ficha = this.actual;
    if (ficha.tipo === 'fin') return new ErrorSql(`La consulta se acaba antes de tiempo: esperaba ${esperado}.`, ficha);
    const pista = ficha.tipo === 'nombre'
      ? sugerencia(ficha.valor.toUpperCase(), candidatos.map((c) => c.toUpperCase()))
      : '';
    return new ErrorSql(`Esperaba ${esperado} y he encontrado «${this.sql.slice(ficha.inicio, ficha.fin)}».${pista}`, ficha);
  }
}
