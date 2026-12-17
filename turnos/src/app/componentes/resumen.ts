import { Component, computed, inject } from '@angular/core';
import { Estado } from '../estado/estado';
import { plural } from '../motor/explicar';

const EN_PLURAL = { 1: 'mañanas', 2: 'tardes', 3: 'noches' } as const;
const lista = new Intl.ListFormat('es-ES', { type: 'conjunction' });

/** Cómo queda la quincena para cada persona. */
@Component({
  selector: 'tn-resumen',
  templateUrl: './resumen.html',
  styleUrl: './resumen.css',
})
export class Resumen {
  private readonly estado = inject(Estado);

  protected readonly filas = computed(() =>
    this.estado.revision().porPersona.map((cuenta, persona) => {
      const { nombre, maxTurnos, evita, pideLibrar } = this.estado.personas[persona];
      const dias = pideLibrar.map((dia) => Number(this.estado.dias[dia].fecha.slice(-2)));
      const pide = [
        evita.length ? `evitar ${lista.format(evita.map((t) => EN_PLURAL[t]))}` : '',
        dias.length ? `librar el ${lista.format(dias.map(String))}` : '',
      ].filter(Boolean);
      const sinAtender = cuenta.evitados + cuenta.pedidosSinAtender;
      return {
        ...cuenta,
        nombre,
        maxTurnos,
        pide: pide.length ? lista.format(pide) : 'Nada',
        balance: !pide.length
          ? ''
          : sinAtender === 0
            ? 'Atendido'
            : plural(sinAtender, 'día sin atender', 'días sin atender'),
      };
    }),
  );
}
