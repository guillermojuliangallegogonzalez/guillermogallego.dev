import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

/** El planificador de turnos es una aplicación Angular ya compilada en public/. */
function servirTurnos(): Plugin {
  return {
    name: 'servir-turnos',
    configureServer(servidor) {
      servidor.middlewares.use((peticion, _respuesta, siguiente) => {
        if (/^\/proyectos\/turnos\/?(\?.*)?$/.test(peticion.url ?? '')) {
          peticion.url = '/proyectos/turnos/index.html';
        }
        siguiente();
      });
    },
  };
}

const pagina = (ruta: string) => resolve(import.meta.dirname, ruta, 'index.html');

export default defineConfig({
  appType: 'mpa',
  // Los turnos tienen sus propias pruebas en turnos/
  test: { include: ['src/**/*.test.ts'] },
  plugins: [servirTurnos()],
  build: {
    target: 'es2022',
    // Three.js entero; se carga aparte, con el texto ya en pantalla
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      input: {
        portada: pagina('.'),
        sql: pagina('proyectos/sql'),
        pizarra: pagina('proyectos/pizarra'),
        oceano: pagina('proyectos/oceano'),
      },
    },
  },
});
