import { crearAzar } from '../../comun/azar';
import { arbol, bloques, oleaje, trazos } from './formas';
import { FOTO, PIXELES_POR_UNIDAD, type DatosParticulas, type PixelesRetrato } from './medidas';
import { aEscenaX, aEscenaY, profundidadEn } from './relieve';

/** Por debajo de esta fila de la foto, la figura se va perdiendo en el agua. */
const FILA_FINAL = 520;
const FILA_CUELLO = 250;

/**
 * Reparte las partículas sobre la figura: la probabilidad de cada píxel depende
 * de su brillo, con más densidad en la cara, y se elige por búsqueda binaria
 * sobre la suma acumulada.
 */
function repartirRetrato(pixeles: PixelesRetrato, total: number, azar: () => number) {
  const { ancho, alto } = FOTO;
  const acumulado = new Float64Array(ancho * alto);
  let suma = 0;
  for (let i = 0; i < acumulado.length; i++) {
    const fila = Math.floor(i / ancho);
    if (pixeles.figura[i] > 0.6 && fila < FILA_FINAL) {
      const densidad = fila < FILA_CUELLO ? 1.75 : 1;
      const desvanecer = 1 - Math.max(0, (fila - 330) / 190);
      suma += (0.45 + pixeles.brillo[i] * 0.8) * densidad * desvanecer * desvanecer;
    }
    acumulado[i] = suma;
  }

  const retrato = new Float32Array(total * 4);
  const normal = new Float32Array(total * 3);
  const brillo = new Float32Array(total);
  const z = (x: number, y: number) => profundidadEn(pixeles.relieve, x, y);

  for (let k = 0; k < total; k++) {
    const objetivo = azar() * suma;
    let desde = 0;
    let hasta = acumulado.length - 1;
    while (desde < hasta) {
      const medio = (desde + hasta) >> 1;
      if (acumulado[medio] < objetivo) desde = medio + 1;
      else hasta = medio;
    }
    const x = desde % ancho;
    const y = Math.floor(desde / ancho);
    const pendienteX = ((z(x + 2, y) - z(x - 2, y)) / 4) * PIXELES_POR_UNIDAD;
    const pendienteY = ((z(x, y + 2) - z(x, y - 2)) / 4) * PIXELES_POR_UNIDAD;
    const modulo = Math.hypot(pendienteX, pendienteY, 1);

    retrato.set([aEscenaX(x + azar()), aEscenaY(y + azar()), z(x, y), 0], k * 4);
    normal.set([-pendienteX / modulo, pendienteY / modulo, 1 / modulo], k * 3);
    brillo[k] = pixeles.brillo[desde];
  }
  return { retrato, normal, brillo };
}

export function crearParticulas(pixeles: PixelesRetrato, total: number): DatosParticulas {
  const azar = crearAzar(7);
  const aleatorios = new Float32Array(total * 4);
  for (let i = 0; i < aleatorios.length; i++) aleatorios[i] = azar();
  return {
    ...repartirRetrato(pixeles, total, azar),
    formas: [arbol(total, azar), bloques(total, azar), trazos(total, azar), oleaje(total, azar)],
    azar: aleatorios,
  };
}
