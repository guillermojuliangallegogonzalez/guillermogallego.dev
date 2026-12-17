import * as THREE from 'three';
import { el, iniciarPagina, sinMovimiento } from '../comun/pagina';
import { Mar } from './mar';

iniciarPagina();

const numero = new Intl.NumberFormat('es-ES');

function arrancar(): void {
  const lienzo = el<HTMLCanvasElement>('#mar');
  const marco = el('.marco');
  const mar = new Mar(lienzo);

  const opciones = [...document.querySelectorAll<HTMLInputElement>('input[name=cantidad]')];
  const inicial = innerWidth <= 820 ? '256' : '512';
  const poblar = (lado: string) => {
    mar.poblar(Number(lado));
    el('#cuantas').textContent = numero.format(mar.total);
  };
  opciones.forEach((opcion) => {
    opcion.checked = opcion.value === inicial;
    opcion.addEventListener('change', () => poblar(opcion.value));
  });
  poblar(inicial);

  const viento = el<HTMLInputElement>('#viento');
  const leerViento = () => { mar.viento = Number(viento.value); };
  viento.addEventListener('input', leerViento);
  leerViento();

  // El puntero se proyecta sobre el plano del agua
  const rayo = new THREE.Raycaster();
  const agua = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const cruce = new THREE.Vector3();
  let anterior: THREE.Vector3 | null = null;
  function sobreElAgua(evento: PointerEvent): THREE.Vector3 | null {
    const caja = lienzo.getBoundingClientRect();
    rayo.setFromCamera(new THREE.Vector2(((evento.clientX - caja.left) / caja.width) * 2 - 1, 1 - ((evento.clientY - caja.top) / caja.height) * 2), mar.camara);
    return rayo.ray.intersectPlane(agua, cruce);
  }
  lienzo.addEventListener('pointermove', (evento) => {
    const punto = sobreElAgua(evento);
    if (punto && anterior) {
      const recorrido = Math.min(punto.distanceTo(anterior), 0.8);
      if (recorrido > 0.02) mar.golpear({ x: punto.x, z: punto.z, fuerza: -recorrido * 4.2, radio: 0.34 });
    }
    anterior = punto ? punto.clone() : null;
  });
  lienzo.addEventListener('pointerleave', () => { anterior = null; });
  lienzo.addEventListener('pointerdown', (evento) => {
    const punto = sobreElAgua(evento);
    if (punto) mar.golpear({ x: punto.x, z: punto.z, fuerza: -6.5, radio: 0.5 });
  });

  el('#ola').addEventListener('click', () => {
    if (pausado) alternarPausa();
    for (let i = 0; i < 9; i++) mar.golpear({ x: -4 + i, z: -2.2, fuerza: -4.6, radio: 0.75 });
  });

  let pausado = sinMovimiento;
  const botonPausa = el<HTMLButtonElement>('#pausa');
  const pintarPausa = () => { botonPausa.textContent = pausado ? 'Reanudar' : 'Pausar'; };
  function alternarPausa(): void {
    pausado = !pausado;
    pintarPausa();
  }
  botonPausa.addEventListener('click', alternarPausa);
  pintarPausa();

  new ResizeObserver(() => {
    mar.redimensionar(marco.clientWidth, marco.clientHeight);
    mar.pintar();
  }).observe(marco);
  mar.redimensionar(marco.clientWidth, marco.clientHeight);

  let enPantalla = true;
  new IntersectionObserver(([entrada]) => { enPantalla = entrada.isIntersecting; }).observe(marco);

  // Un primer golpe para que haya algo que ver sin tocar nada
  for (let i = 0; i < 70; i++) mar.avanzar(1 / 60);
  mar.golpear({ x: 1.1, z: 1.2, fuerza: -7, radio: 0.55 });
  for (let i = 0; i < 22; i++) mar.avanzar(1 / 60);
  mar.pintar();

  const ritmo = el('#ritmo');
  let ultimo = performance.now();
  let desde = ultimo;
  let cuadros = 0;
  function cuadro(ahora: number): void {
    requestAnimationFrame(cuadro);
    const dt = (ahora - ultimo) / 1000;
    ultimo = ahora;
    if (!enPantalla || pausado) {
      desde = ahora;
      cuadros = 0;
      return;
    }
    mar.avanzar(dt);
    mar.pintar();
    if (++cuadros && ahora - desde > 700) {
      ritmo.textContent = String(Math.round((cuadros * 1000) / (ahora - desde)));
      desde = ahora;
      cuadros = 0;
    }
  }
  requestAnimationFrame(cuadro);
}

try {
  arrancar();
} catch (error) {
  console.error(error);
  el('.demo').classList.add('sin-gpu');
  el('#aviso').hidden = false;
}
