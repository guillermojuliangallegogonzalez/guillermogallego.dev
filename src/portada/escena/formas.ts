/**
 * Las figuras en las que se convierte el retrato, una por proyecto.
 * Cada partícula es [x, y, z, w]: w es su brillo, más 2 si lleva el color de acento.
 */
type Punto = [number, number, number, number];
type Azar = () => number;

const ACENTO = 2;

function rellenar(total: number, siguiente: () => Punto): Float32Array {
  const datos = new Float32Array(total * 4);
  for (let i = 0; i < total; i++) datos.set(siguiente(), i * 4);
  return datos;
}

/** Suma de cuatro tiradas: una campana barata, centrada en cero. */
const campana = (azar: Azar) => (azar() + azar() + azar() + azar() - 2) * 0.87;

type Caja = { x: number; y: number; z: number; ancho: number; alto: number; fondo: number; acento?: boolean };

/** Un punto al azar en las aristas o caras visibles de una caja. */
function puntoEnCaja(azar: Azar, caja: Caja): Punto {
  const extremo = () => (azar() < 0.5 ? -0.5 : 0.5);
  let x = azar() - 0.5;
  let y = azar() - 0.5;
  let z = azar() - 0.5;
  let brillo: number;
  const enArista = azar() < 0.13;
  const eleccion = azar();

  if (enArista) {
    brillo = 0.8;
    if (eleccion < 0.45) { y = extremo(); z = extremo(); }
    else if (eleccion < 0.7) { x = extremo(); z = extremo(); }
    else { x = extremo(); y = extremo(); }
  } else if (eleccion < 0.5) { z = 0.5; brillo = 0.5; }
  else if (eleccion < 0.8) { y = 0.5; brillo = 0.95; }
  else { x = extremo(); brillo = 0.2; }

  return [caja.x + x * caja.ancho, caja.y + y * caja.alto, caja.z + z * caja.fondo, brillo + (caja.acento ? ACENTO : 0)];
}

/** Base de datos: un árbol B+ con el camino de una búsqueda en color. */
export function arbol(total: number, azar: Azar): Float32Array {
  const raiz = { x: 0, y: 1.18 };
  const ramas = [-1.22, 0, 1.22].map((x) => ({ x, y: 0.28 }));
  const hojas = Array.from({ length: 9 }, (_, i) => ({ x: -1.7 + i * 0.425, y: -0.6 }));
  const ramaBuscada = 1;
  const hojaBuscada = 5;
  const indice = (n: number) => Math.floor(azar() * n);

  const enCable = (a: { x: number; y: number }, b: { x: number; y: number }, brillo: number, acento: boolean): Punto => {
    const t = azar();
    const suave = t * t * (3 - 2 * t);
    return [a.x + (b.x - a.x) * suave + campana(azar) * 0.013, a.y + (b.y - a.y) * t, campana(azar) * 0.007, brillo + (acento ? ACENTO : 0)];
  };

  return rellenar(total, () => {
    const parte = azar();
    if (parte < 0.22) return puntoEnCaja(azar, { ...raiz, z: 0, ancho: 0.95, alto: 0.26, fondo: 0.3, acento: true });
    if (parte < 0.42) {
      const i = indice(3);
      return puntoEnCaja(azar, { ...ramas[i], z: 0, ancho: 0.74, alto: 0.22, fondo: 0.28, acento: i === ramaBuscada });
    }
    if (parte < 0.74) {
      const i = indice(9);
      return puntoEnCaja(azar, { ...hojas[i], z: 0, ancho: 0.34, alto: 0.2, fondo: 0.26, acento: i === hojaBuscada });
    }
    if (azar() < 0.35) {
      const i = indice(3);
      return enCable({ x: raiz.x + (i - 1) * 0.3, y: raiz.y - 0.13 }, { x: ramas[i].x, y: ramas[i].y + 0.11 }, 0.3, i === ramaBuscada);
    }
    const i = indice(9);
    const rama = ramas[Math.floor(i / 3)];
    return enCable({ x: rama.x + ((i % 3) - 1) * 0.22, y: rama.y - 0.11 }, { x: hojas[i].x, y: hojas[i].y + 0.1 }, 0.3, i === hojaBuscada);
  });
}

/** Turnos: siete días por cinco filas de bloques de distinta altura. */
export function bloques(total: number, azar: Azar): Float32Array {
  const alturas = Array.from({ length: 35 }, () => 0.1 + Math.pow(azar(), 1.7) * 1.05);
  const destacados = new Set([3, 12, 20, 29]);
  // Los bloques altos tienen más superficie y necesitan más partículas
  const peso = (altura: number) => altura + 0.2;
  const suma = alturas.reduce((s, a) => s + peso(a), 0);

  return rellenar(total, () => {
    let resto = azar() * suma;
    let i = 0;
    while (i < 34 && (resto -= peso(alturas[i])) > 0) i++;
    const alto = alturas[i];
    return puntoEnCaja(azar, {
      x: -1.5 + (i % 7) * 0.5, y: -0.82 + alto / 2, z: -1 + Math.floor(i / 7) * 0.5,
      ancho: 0.38, alto, fondo: 0.38, acento: destacados.has(i),
    });
  });
}

/** Pizarra: dos trazos, uno por persona, que se cruzan y se entrelazan. */
export function trazos(total: number, azar: Azar): Float32Array {
  const hebras = 26;
  return rellenar(total, () => {
    const persona = azar() < 0.5 ? 0 : 1;
    const hebra = Math.floor(azar() * hebras) / hebras - 0.5;
    const t = azar() * 2 - 1;
    const angulo = t * 4.1 + persona * Math.PI;
    const ancho = hebra * (0.16 + 0.34 * Math.exp(-t * t * 1.6));
    const giro = angulo * 0.7 + persona;
    return [
      t * 2.05 + campana(azar) * 0.004,
      0.3 + Math.sin(angulo) * 0.52 + ancho * Math.cos(giro) + campana(azar) * 0.004,
      Math.cos(angulo) * 0.52 + ancho * Math.sin(giro) + campana(azar) * 0.004,
      0.16 + 0.5 * (1 - Math.abs(hebra) * 1.6) + (persona === 0 ? ACENTO : 0),
    ];
  });
}

/** Océano: una lámina de partículas; el oleaje lo calcula el sombreador. */
export function oleaje(total: number, azar: Azar): Float32Array {
  return rellenar(total, () => {
    const z = -9 + Math.pow(azar(), 0.62) * 12.2;
    return [(azar() - 0.5) * (17 - z * 0.9), -0.5, z, 0.8];
  });
}
