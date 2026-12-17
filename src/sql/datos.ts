import { Azar } from './motor/azar';
import { BaseDatos } from './motor/base-datos';
import type { Fila } from './motor/valores';

/** Red de autobuses de una ciudad inventada, Vallebruma. Todo sale de esta semilla. */
const SEMILLA = 1931;
const VIAJES = 20_000;
const TARJETAS = 1_500;
const DIAS = 90;
const PRIMER_DIA = Date.UTC(2025, 2, 1);

const ESQUEMA = [
  'CREATE TABLE lineas (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, frecuencia INTEGER NOT NULL)',
  'CREATE TABLE paradas (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, barrio TEXT NOT NULL, marquesina BOOLEAN NOT NULL)',
  'CREATE TABLE tarjetas (id INTEGER PRIMARY KEY, tipo TEXT NOT NULL, alta TEXT NOT NULL, saldo REAL NOT NULL)',
  `CREATE TABLE viajes (
    id INTEGER PRIMARY KEY, tarjeta INTEGER NOT NULL, linea INTEGER NOT NULL, parada INTEGER NOT NULL,
    fecha TEXT NOT NULL, minutos INTEGER, importe REAL NOT NULL)`,
];

/** Índices que se pueden quitar y poner desde la página. */
export const INDICES = [
  { nombre: 'viajes_tarjeta', tabla: 'viajes', columna: 'tarjeta' },
  { nombre: 'viajes_fecha', tabla: 'viajes', columna: 'fecha' },
  { nombre: 'viajes_parada', tabla: 'viajes', columna: 'parada' },
] as const;

const LINEAS = [
  'Circular del Río', 'Estación y Hospital', 'Puerto Viejo', 'Universidad', 'Mirador y Centro', 'Mercado Norte',
  'Playa Larga', 'Polígono Sur', 'Molinos', 'Estadio', 'Colinas', 'Nocturna',
];
const BARRIOS = ['Centro', 'Puerto Viejo', 'Las Colinas', 'Molinos', 'Ribera', 'Estación', 'Mirador', 'Huertas'];
const VIAS = ['Plaza', 'Calle', 'Paseo', 'Avenida'];
const LUGARES = [
  'del Molino', 'de la Fuente', 'del Faro', 'de la Aduana', 'del Olmo', 'de la Alameda', 'del Reloj', 'de los Curtidores',
  'del Arsenal', 'de la Noria', 'del Cierzo', 'de las Salinas', 'del Puente', 'de la Imprenta', 'del Almendro', 'de la Cantera',
  'del Teatro', 'de los Tejedores', 'del Vado', 'de la Ermita', 'del Castillo', 'de la Vega', 'del Herrero', 'de la Niebla',
  'del Astillero', 'de los Jardines', 'del Manantial', 'de la Torre', 'del Mercado', 'de las Cigüeñas', 'del Roble', 'de la Cuesta',
  'del Observatorio', 'de la Lonja', 'del Laurel', 'de los Alfareros', 'del Horno', 'de la Muralla', 'del Embarcadero', 'de la Encina',
];
const TIPOS = ['normal', 'normal', 'normal', 'joven', 'joven', 'mayor'] as const;
const PRECIO = { normal: 1.2, joven: 0.6, mayor: 0.3 };

export function crearBaseDeEjemplo(): BaseDatos {
  const azar = new Azar(SEMILLA);
  const bd = new BaseDatos();
  for (const sql of ESQUEMA) bd.ejecutar(sql);

  bd.cargar('lineas', LINEAS.map((nombre, i): Fila => [i + 1, nombre, azar.elegir([8, 10, 12, 15, 20, 30])]));

  const paradas = VIAS.flatMap((via) => LUGARES.map((lugar) => `${via} ${lugar}`));
  bd.cargar('paradas', paradas.map((nombre, i): Fila => [i + 1, nombre, azar.elegir(BARRIOS), azar.siguiente() < 0.6]));

  const tipos = Array.from({ length: TARJETAS }, () => azar.elegir(TIPOS));
  bd.cargar('tarjetas', tipos.map((tipo, i): Fila => [
    i + 1, tipo, fecha(-azar.entero(1, 1000) * 1440).slice(0, 10), azar.entero(0, 6000) / 100,
  ]));

  // Los viajes se guardan según ocurren, así que el orden de la tabla sigue a la fecha y no a la tarjeta.
  const minutos = Array.from({ length: VIAJES }, () => azar.entero(0, DIAS - 1) * 1440 + horaDelDia(azar)).sort((a, b) => a - b);
  bd.cargar('viajes', minutos.map((minuto, i): Fila => {
    const tarjeta = azar.entero(1, TARJETAS);
    // Una de cada doce veces nadie valida la tarjeta al bajar y la duración queda sin saber.
    const duracion = azar.siguiente() < 1 / 12 ? null : azar.entero(3, 45);
    // La suma de dos tiradas hace que las líneas del medio lleven más gente.
    const linea = azar.entero(1, 6) + azar.entero(0, 6);
    return [i + 1, tarjeta, linea, azar.entero(1, paradas.length), fecha(minuto), duracion, PRECIO[tipos[tarjeta - 1]!]];
  }));

  for (const { nombre, tabla, columna } of INDICES) bd.ejecutar(`CREATE INDEX ${nombre} ON ${tabla} (${columna})`);
  // Calcularlas ahora evita que la primera consulta cargue con ese tiempo.
  for (const tabla of bd.tablas.values()) tabla.estadisticas();
  return bd;
}

/** Con más viajes a primera hora y a media tarde. */
function horaDelDia(azar: Azar): number {
  const r = azar.siguiente();
  if (r < 0.35) return azar.entero(7 * 60, 9 * 60 + 30);
  if (r < 0.65) return azar.entero(17 * 60, 20 * 60);
  return azar.entero(6 * 60, 23 * 60 + 59);
}

/** Minutos desde el primer día como «2025-03-01 07:42»: en texto se ordena igual que en el calendario. */
function fecha(minutos: number): string {
  return new Date(PRIMER_DIA + minutos * 60_000).toISOString().slice(0, 16).replace('T', ' ');
}
