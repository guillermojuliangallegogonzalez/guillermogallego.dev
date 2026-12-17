import './portada.css';
import { el, iniciarPagina, sinMovimiento } from '../comun/pagina';
import type { NombreLuz } from './escena/luces';

iniciarPagina();

const raiz = document.documentElement;
const capitulos = [...document.querySelectorAll<HTMLElement>('.capitulo')];
const detalle = el('.detalle');
const contacto = el('.contacto');

raiz.classList.add('js');
for (const capitulo of capitulos) {
  [...capitulo.firstElementChild!.children].forEach((hijo, i) => (hijo as HTMLElement).style.setProperty('--i', String(i)));
}

/** Suma, capítulo a capítulo, cuánto ha entrado cada uno en pantalla. */
function capituloActual(): number {
  const alto = innerHeight;
  return capitulos.slice(1).reduce((suma, capitulo) => {
    const avance = (scrollY - (capitulo.offsetTop - alto * 0.85)) / (alto * 0.95);
    return suma + Math.min(1, Math.max(0, avance));
  }, 0);
}

function mostrarTextos(entrada: number): void {
  const alto = innerHeight;
  capitulos.forEach((capitulo, i) => {
    const { top, bottom } = capitulo.getBoundingClientRect();
    const ultimo = i === capitulos.length - 1;
    capitulo.classList.toggle('visible', entrada > 0.28 && top < alto * 0.42 && bottom > alto * (ultimo ? 0.1 : 0.72));
  });
}

const luces = [...document.querySelectorAll<HTMLButtonElement>('.luces [data-luz]')];
let cambiarEnEscena: ((nombre: NombreLuz) => void) | undefined;

function elegirLuz(nombre: NombreLuz): void {
  raiz.dataset.luz = nombre;
  luces.forEach((boton) => boton.setAttribute('aria-pressed', String(boton.dataset.luz === nombre)));
  cambiarEnEscena?.(nombre);
}
luces.forEach((boton) => boton.addEventListener('click', () => elegirLuz(boton.dataset.luz as NombreLuz)));

async function arrancarEscena(): Promise<void> {
  const lienzo = el<HTMLCanvasElement>('#escena');
  // Three.js pesa: se carga aparte, con el texto ya en pantalla
  const { crearEscena } = await import('./escena/escena');
  const escena = await crearEscena({
    lienzo,
    movil: innerWidth <= 820,
    quieta: sinMovimiento,
    sinEntrada: scrollY > innerHeight * 0.5,
    capitulo: capituloActual,
    // El bloque de experiencia la tapa entera; vuelve a verse en el contacto
    visible: () => detalle.getBoundingClientRect().top > 0 || contacto.getBoundingClientRect().top < innerHeight,
    alAvanzar: mostrarTextos,
  });
  cambiarEnEscena = escena.cambiarLuz;
  elegirLuz((raiz.dataset.luz as NombreLuz) ?? 'cobre');
  raiz.classList.add('con-escena');

  const pausa = el<HTMLButtonElement>('#pausa');
  pausa.hidden = sinMovimiento;
  let pausada = false;
  pausa.addEventListener('click', () => {
    pausada = !pausada;
    escena.pausar(pausada);
    pausa.textContent = pausada ? 'Reanudar' : 'Pausar';
  });
}

arrancarEscena().catch((error: unknown) => {
  // Sin WebGL la página sigue entera, con una imagen fija de fondo
  console.error('No se ha podido iniciar la escena 3D', error);
  raiz.classList.add('sin-escena');
  const actualizar = () => mostrarTextos(1);
  addEventListener('scroll', actualizar, { passive: true });
  actualizar();
});
