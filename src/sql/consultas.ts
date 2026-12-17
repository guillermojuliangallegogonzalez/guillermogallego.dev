/** Consultas de ejemplo de la página. La primera se ejecuta al cargar. */
export const CONSULTAS: readonly { nombre: string; sql: string }[] = [
  {
    nombre: 'Los viajes de una tarjeta',
    sql: `SELECT id, fecha, linea, minutos, importe
FROM viajes
WHERE tarjeta = 731
ORDER BY fecha`,
  },
  {
    nombre: 'Qué pasó una mañana',
    sql: `SELECT id, fecha, tarjeta, parada
FROM viajes
WHERE fecha BETWEEN '2025-04-14 07:00' AND '2025-04-14 10:00'`,
  },
  {
    nombre: 'Quién sube en las paradas del Faro',
    sql: `SELECT p.nombre AS parada, v.fecha, t.tipo, v.minutos
FROM paradas p
JOIN viajes v ON v.parada = p.id
JOIN tarjetas t ON t.id = v.tarjeta
WHERE p.nombre IN ('Plaza del Faro', 'Calle del Faro', 'Paseo del Faro')
ORDER BY v.fecha`,
  },
  {
    nombre: 'Barrios con más viajes',
    sql: `SELECT p.barrio, COUNT(*) AS viajes, AVG(v.minutos) AS media
FROM viajes v
JOIN paradas p ON p.id = v.parada
GROUP BY p.barrio
HAVING COUNT(*) > 2500
ORDER BY viajes DESC`,
  },
  {
    nombre: 'Viajes sin hora de bajada',
    sql: `SELECT l.nombre AS linea, COUNT(*) AS sin_bajada
FROM viajes v
JOIN lineas l ON l.id = v.linea
WHERE v.minutos IS NULL
GROUP BY l.nombre
ORDER BY sin_bajada DESC`,
  },
  {
    nombre: 'Cuando el índice no compensa',
    sql: `SELECT COUNT(*) AS viajes, SUM(importe) AS total
FROM viajes
WHERE tarjeta > 300`,
  },
];
