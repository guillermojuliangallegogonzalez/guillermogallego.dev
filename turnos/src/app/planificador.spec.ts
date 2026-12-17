import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Estado } from './estado/estado';
import { Final, Motor } from './estado/motor';
import { optimizarDeUnaVez, Opciones, Progreso } from './motor/optimizar';
import { Cuadrante, Problema } from './motor/tipos';
import { Planificador } from './planificador';

// El navegador simulado de las pruebas no sabe desplazar la página
Element.prototype.scrollIntoView ??= () => undefined;

/** jsdom no tiene Web Workers: se ejecuta el motor de verdad en el mismo hilo y con menos vueltas. */
class MotorEnElMismoHilo {
  async cuadrar(
    problema: Problema,
    partida: Cuadrante,
    opciones: Opciones,
    alProgresar: (p: Progreso) => void,
  ): Promise<Final> {
    const progreso = optimizarDeUnaVez(problema, partida, { ...opciones, iteraciones: 400_000 });
    alProgresar(progreso);
    return { progreso, detenido: false };
  }
  detener(): void {}
}

describe('Planificador', () => {
  let fixture: ComponentFixture<Planificador>;
  let pagina: HTMLElement;
  let estado: Estado;

  beforeEach(async () => {
    window.matchMedia ??= ((media: string) => ({
      matches: false,
      media,
    })) as typeof window.matchMedia;
    TestBed.configureTestingModule({
      providers: [{ provide: Motor, useClass: MotorEnElMismoHilo }],
    });
    fixture = TestBed.createComponent(Planificador);
    pagina = fixture.nativeElement;
    document.body.append(pagina);
    estado = TestBed.inject(Estado);
    await fixture.whenStable();
  });

  afterEach(() => pagina.remove());

  const casilla = (fila: number, dia: number) =>
    pagina.querySelector<HTMLElement>(`td[data-fila="${fila}"][data-dia="${dia}"]`)!;
  const teclear = async (key: string, opciones: KeyboardEventInit = {}) => {
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opciones }),
    );
    await fixture.whenStable();
  };
  const boton = (texto: string) =>
    [...pagina.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto)!;

  it('arranca con el borrador y sus incumplimientos a la vista', () => {
    expect(pagina.querySelectorAll('td[role="gridcell"]')).toHaveLength(14 * (14 + 3));
    expect(pagina.querySelectorAll('td.fallo').length).toBeGreaterThan(0);
    expect(pagina.querySelector('tn-diagnostico')!.textContent).toContain('está ausente');
  });

  it('al cuadrar desaparecen los incumplimientos y se anuncia', async () => {
    boton('Cuadrar turnos').click();
    await vi.waitFor(() => expect(estado.ocupado()).toBe(false), 10_000);
    await fixture.whenStable();
    expect(pagina.querySelectorAll('td.fallo, td.falta')).toHaveLength(0);
    expect(pagina.querySelector('[aria-live]')!.textContent).toContain(
      'Se cumplen todas las reglas duras',
    );

    boton('Deshacer').click();
    await fixture.whenStable();
    expect(estado.incumplimientos().length).toBeGreaterThan(0);
  });

  it('solo hay una parada de tabulador y las flechas la mueven', async () => {
    casilla(0, 0).focus();
    await teclear('ArrowRight');
    await teclear('ArrowDown');
    expect(document.activeElement).toBe(casilla(1, 1));
    await teclear('End', { ctrlKey: true });
    expect(document.activeElement).toBe(casilla(16, 13));
    await teclear('ArrowDown');
    expect(document.activeElement).toBe(casilla(16, 13));
    expect(pagina.querySelectorAll('td[tabindex="0"]')).toHaveLength(1);
  });

  it('una tecla pone y fija el turno, y Control+Z lo deshace', async () => {
    casilla(0, 0).focus();
    const antes = estado.cuadrante()[0];
    await teclear('n');
    expect(casilla(0, 0).getAttribute('aria-label')).toContain('noche, fijado');
    await teclear('z', { ctrlKey: true });
    expect(estado.cuadrante()[0]).toBe(antes);
    expect(casilla(0, 0).classList.contains('fijado')).toBe(false);
  });

  it('el panel edita la primera casilla y explica lo que rompe', async () => {
    casilla(0, 0).click();
    await fixture.whenStable();
    const panel = pagina.querySelector('tn-panel-casilla')!;
    expect(panel.querySelector('h3')!.textContent).toBe('Lucía Ferrer');
    panel.querySelectorAll<HTMLButtonElement>('.opciones button')[3].click();
    await fixture.whenStable();
    expect(panel.textContent).toContain(
      'Lucía Ferrer descansa 0 horas entre la noche del lunes 11 y la mañana del martes 12',
    );
  });

  it('marcar una ausencia libera el día y el motor la respeta', async () => {
    estado.alternarAusencia(0);
    await estado.cuadrar(true);
    expect(estado.cuadrante()[0]).toBe(0);
    expect(estado.problema().ausencias[0]).toBe(1);
  });

  it('pulsar un puesto sin cubrir explica por qué no lo hace cada persona', async () => {
    estado.probarCasoImposible();
    await estado.cuadrar(true);
    await fixture.whenStable();
    expect(pagina.querySelector('tn-diagnostico')!.textContent).toContain('Así no tiene solución');
    const hueco = pagina.querySelector<HTMLElement>('td.falta')!;
    hueco.click();
    await fixture.whenStable();
    expect(pagina.querySelector('tn-panel-casilla')!.textContent).toContain('están ausentes');
  });

  it('arrastrar un peso es un solo paso al deshacer', () => {
    const inicial = estado.pesos().noches;
    estado.cambiarPeso('noches', 7);
    estado.cambiarPeso('noches', 9);
    estado.terminarGesto();
    estado.deshacer();
    expect(estado.pesos().noches).toBe(inicial);
  });
});
