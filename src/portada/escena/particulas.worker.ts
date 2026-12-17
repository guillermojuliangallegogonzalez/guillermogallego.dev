import type { PixelesRetrato } from './medidas';
import { crearParticulas } from './particulas';

self.onmessage = ({ data }: MessageEvent<{ pixeles: PixelesRetrato; total: number }>) => {
  const datos = crearParticulas(data.pixeles, data.total);
  const transferibles = [datos.retrato, datos.normal, datos.brillo, datos.azar, ...datos.formas].map((d) => d.buffer);
  self.postMessage(datos, { transfer: transferibles });
};
