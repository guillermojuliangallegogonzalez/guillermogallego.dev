// Compila la aplicación Angular de turnos y la deja en public/proyectos/turnos.
// Si nada ha cambiado desde la última compilación, no hace nada.
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const origen = join(import.meta.dirname, '..', 'turnos');
const salida = join(import.meta.dirname, '..', 'public', 'proyectos', 'turnos');

const ultimoCambio = (ruta) =>
  statSync(ruta).isDirectory()
    ? Math.max(0, ...readdirSync(ruta).map((nombre) => ultimoCambio(join(ruta, nombre))))
    : statSync(ruta).mtimeMs;

const fuentes = ['src', 'public', 'angular.json', 'package.json', '../src/estilo'].map((f) => join(origen, f)).filter(existsSync);
const indice = join(salida, 'index.html');
const alDia = existsSync(indice) && Math.max(...fuentes.map(ultimoCambio)) < statSync(indice).mtimeMs;

if (!alDia) {
  const opciones = { cwd: origen, stdio: 'inherit' };
  if (!existsSync(join(origen, 'node_modules'))) execSync('npm ci', opciones);
  execSync('npm run build', opciones);
  rmSync(salida, { recursive: true, force: true });
  cpSync(join(origen, 'dist', 'turnos', 'browser'), salida, { recursive: true });
}
