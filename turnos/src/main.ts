import { provideBrowserGlobalErrorListeners } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { Planificador } from './app/planificador';

// Sin zone.js: desde Angular 21 la detección de cambios la disparan las señales.
bootstrapApplication(Planificador, {
  providers: [provideBrowserGlobalErrorListeners()],
}).catch((error: unknown) => console.error(error));

// Estadísticas de Vercel, solo en la web publicada
if (!['localhost', '127.0.0.1'].includes(location.hostname)) {
  const guion = document.createElement('script');
  guion.src = '/_vercel/insights/script.js';
  guion.defer = true;
  document.head.append(guion);
}
