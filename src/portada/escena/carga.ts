import * as THREE from 'three';
import urlRelieve from '../imagenes/relieve.bin?url';
import urlRetrato from '../imagenes/retrato.webp';
import { FOTO, type DatosParticulas, type PixelesRetrato } from './medidas';

/** El retrato guarda el brillo en el canal rojo y la silueta en el verde. */
async function leerPixeles(imagen: HTMLImageElement): Promise<PixelesRetrato> {
  const { ancho, alto } = FOTO;
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const contexto = lienzo.getContext('2d', { willReadFrequently: true })!;
  contexto.drawImage(imagen, 0, 0, ancho, alto);
  const datos = contexto.getImageData(0, 0, ancho, alto).data;
  const brillo = new Float32Array(ancho * alto);
  const figura = new Float32Array(ancho * alto);
  for (let i = 0; i < brillo.length; i++) {
    brillo[i] = datos[i * 4] / 255;
    figura[i] = datos[i * 4 + 1] / 255;
  }
  const respuesta = await fetch(urlRelieve);
  return { brillo, figura, relieve: new Uint16Array(await respuesta.arrayBuffer()) };
}

function calcularAparte(pixeles: PixelesRetrato, total: number): Promise<DatosParticulas> {
  return new Promise((resolver, rechazar) => {
    const trabajador = new Worker(new URL('./particulas.worker.ts', import.meta.url), { type: 'module' });
    trabajador.onmessage = ({ data }: MessageEvent<DatosParticulas>) => {
      resolver(data);
      trabajador.terminate();
    };
    trabajador.onerror = (error) => rechazar(new Error(error.message));
    trabajador.postMessage({ pixeles, total });
  });
}

export async function cargarEscena(total: number) {
  const textura = await new THREE.TextureLoader().loadAsync(urlRetrato);
  textura.colorSpace = THREE.NoColorSpace;
  textura.anisotropy = 8;
  const pixeles = await leerPixeles(textura.image as HTMLImageElement);
  return { textura, relieve: pixeles.relieve, datos: await calcularAparte(pixeles, total) };
}
