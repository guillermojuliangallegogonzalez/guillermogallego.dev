import { Component, inject } from '@angular/core';
import { Estado } from '../estado/estado';
import { Pesos } from '../motor/tipos';

interface Regla {
  readonly clave: keyof Pesos;
  readonly nombre: string;
  readonly detalle: string;
}

/** Importancia de cada regla blanda y semilla de la búsqueda. */
@Component({
  selector: 'tn-ajustes',
  templateUrl: './ajustes.html',
  styleUrl: './ajustes.css',
})
export class Ajustes {
  protected readonly estado = inject(Estado);

  protected readonly reglas: readonly Regla[] = [
    {
      clave: 'preferencias',
      nombre: 'Peticiones personales',
      detalle: 'Turnos que alguien prefiere evitar y días que ha pedido librar.',
    },
    {
      clave: 'noches',
      nombre: 'Reparto de noches',
      detalle: 'Que no recaigan siempre en las mismas personas.',
    },
    {
      clave: 'findes',
      nombre: 'Reparto de fines de semana',
      detalle: 'Que todo el mundo trabaje parecido en sábado y domingo.',
    },
    {
      clave: 'libresSueltos',
      nombre: 'Evitar libres sueltos',
      detalle: 'Un único día libre entre dos de trabajo.',
    },
  ];

  protected mover(clave: keyof Pesos, evento: Event): void {
    this.estado.cambiarPeso(clave, (evento.target as HTMLInputElement).valueAsNumber);
  }

  protected cambiarSemilla(evento: Event): void {
    const campo = evento.target as HTMLInputElement;
    if (campo.validity.valid && campo.value !== '') this.estado.semilla.set(campo.valueAsNumber);
    else campo.value = String(this.estado.semilla());
  }
}
