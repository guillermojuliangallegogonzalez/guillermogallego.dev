import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { cargarEscena } from './carga';
import { LUCES, aVector, type NombreLuz } from './luces';
import { FOTO, NIVEL_DEL_MAR, type DatosParticulas } from './medidas';
import { aEscenaX, aEscenaY, profundidadEn } from './relieve';
import * as glsl from './sombreadores';

const SEGUNDOS_DE_ENTRADA = 4.2;
const limitar = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));

export type OpcionesEscena = {
  lienzo: HTMLCanvasElement;
  movil: boolean;
  /** Sin animación: una sola imagen fija por capítulo. */
  quieta: boolean;
  /** Empieza con el retrato ya formado. */
  sinEntrada: boolean;
  /** Capítulo por el que va la página, de 0 (retrato) a 5 (retrato otra vez). */
  capitulo: () => number;
  /** Devuelve si la escena se ve; si no, no se gasta GPU. */
  visible: () => boolean;
  alAvanzar: (entrada: number) => void;
};

export type Escena = {
  cambiarLuz: (nombre: NombreLuz) => void;
  /** Detiene lo que se mueve solo; al bajar por la página la escena sigue cambiando. */
  pausar: (si: boolean) => void;
};

export async function crearEscena(opciones: OpcionesEscena): Promise<Escena> {
  const { lienzo, movil, quieta } = opciones;
  const renderizador = new THREE.WebGLRenderer({ canvas: lienzo, powerPreference: 'high-performance' });
  const { textura, relieve, datos } = await cargarEscena(movil ? 130_000 : 300_000);

  const escena = new THREE.Scene();
  const camara = new THREE.PerspectiveCamera(30, 1, 0.1, 200);

  const tiempo = { value: 0 };
  const comunes = {
    tiempo,
    capitulo: { value: 0 },
    entrada: { value: 0 },
    tamano: { value: 1 },
    giro: { value: 0 },
    escala: { value: 1 },
    exposicion: { value: movil ? 0.5 : 0.62 },
    raton: { value: new THREE.Vector3(99, 99, 0) },
    foco: { value: new THREE.Vector3() },
    lugar: { value: new THREE.Vector3() },
  };
  const delCielo = { tiempo, eclipse: { value: new THREE.Vector3() }, fuerzaEclipse: { value: 1 } };

  escena.add(crearCielo(delCielo), crearMar(delCielo), crearSuperficie(relieve, { ...comunes, foto: { value: textura } }));
  const geometria = geometriaParticulas(datos);
  for (const reflejo of [true, false]) escena.add(crearPuntos(geometria, comunes, reflejo));

  const revelado = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, tiempo: { value: 0 }, apertura: { value: 0 }, resolucion: { value: new THREE.Vector2() },
      sombra: { value: new THREE.Vector3() }, media: { value: new THREE.Vector3() }, clara: { value: new THREE.Vector3() },
      blanco: { value: new THREE.Vector3() }, acento: { value: new THREE.Vector3() },
    },
    vertexShader: glsl.reveladoVertice,
    fragmentShader: glsl.reveladoFragmento,
  });
  const compositor = new EffectComposer(renderizador);
  compositor.addPass(new RenderPass(escena, camara));
  compositor.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.17, 0.6, 0.45));
  compositor.addPass(revelado);

  let calidad = 1;
  function ajustarTamano(): void {
    const { innerWidth: ancho, innerHeight: alto } = window;
    const densidad = Math.min(devicePixelRatio, ancho > 1700 ? 1.25 : 1.6) * calidad;
    const vertical = ancho / alto < 0.8;
    renderizador.setPixelRatio(densidad);
    renderizador.setSize(ancho, alto, false);
    compositor.setPixelRatio(densidad);
    compositor.setSize(ancho, alto);
    camara.aspect = ancho / alto;
    camara.fov = vertical ? 44 : 30;
    camara.updateProjectionMatrix();
    revelado.uniforms.resolucion.value.set(ancho * densidad, alto * densidad);
    comunes.tamano.value = ((alto * densidad) / 900) * 2.15;
    comunes.lugar.value.set(vertical ? 0.05 : Math.min(1.5, (ancho / alto) * 0.9), vertical ? 0.62 : -0.06, 0);
    comunes.escala.value = vertical ? 0.74 : 0.94;
    delCielo.eclipse.value.set(vertical ? 0.05 : 0.29, vertical ? 0.2 : 0.11, -1);
  }
  addEventListener('resize', ajustarTamano);
  ajustarTamano();

  // Posición del puntero, suavizada, entre -1 y 1
  const puntero = { x: -0.45, y: 0.1 };
  const suave = { x: -0.45, y: 0.1 };
  let hayPuntero = false;
  addEventListener('pointermove', (e) => {
    puntero.x = (e.clientX / innerWidth) * 2 - 1;
    puntero.y = 1 - (e.clientY / innerHeight) * 2;
    hayPuntero = true;
  });

  let capitulo = opciones.capitulo();
  let entrada = opciones.sinEntrada || quieta ? 1 : 0;
  let anterior = performance.now();
  let medidos = 0;
  let acumulado = 0;
  let pausada = false;
  const rayo = new THREE.Vector3();

  /** Si el equipo no llega, baja la resolución antes que dar tirones. */
  function vigilarRendimiento(dt: number): void {
    acumulado += dt;
    medidos++;
    if (medidos < 150) return;
    if (acumulado / medidos > 0.028 && calidad > 0.65) {
      calidad *= 0.8;
      ajustarTamano();
    }
    medidos = 0;
    acumulado = 0;
  }

  function cuadro(ahora: number): void {
    requestAnimationFrame(cuadro);
    const dt = Math.min(0.05, (ahora - anterior) / 1000);
    anterior = ahora;
    if (!opciones.visible()) return;
    if (entrada === 1) vigilarRendimiento(dt);

    tiempo.value = quieta ? 6 : tiempo.value + (pausada ? 0 : dt);
    revelado.uniforms.tiempo.value = quieta ? 0 : tiempo.value;
    entrada = Math.min(1, entrada + dt / SEGUNDOS_DE_ENTRADA);
    const entradaSuave = entrada < 0.5 ? 2 * entrada * entrada : 1 - Math.pow(-2 * entrada + 2, 2) / 2;
    comunes.entrada.value = entradaSuave;
    revelado.uniforms.apertura.value = Math.min(1, entrada * 6);
    opciones.alAvanzar(entrada);

    capitulo += (opciones.capitulo() - capitulo) * (quieta ? 1 : 1 - Math.exp(-dt * 4.5));
    comunes.capitulo.value = capitulo;
    delCielo.fuerzaEclipse.value = (0.15 + 0.85 * entradaSuave) * (1 - 0.35 * limitar(capitulo) * (1 - limitar(capitulo - 4)));

    const vivo = quieta ? 0 : 1;
    suave.x += (puntero.x - suave.x) * 0.05;
    suave.y += (puntero.y - suave.y) * 0.05;
    comunes.giro.value = vivo * (suave.x * 0.2 + Math.sin(tiempo.value * 0.23) * 0.04);
    comunes.foco.value.set(suave.x * 1.5, 0.3 + suave.y * 0.7, 0.55);

    const subida = limitar(capitulo - 3) * (1 - limitar(capitulo - 4));
    camara.position.set(
      suave.x * 0.18 * vivo,
      0.16 + suave.y * 0.07 * vivo + subida * 0.55 + Math.sin(tiempo.value * 0.4) * 0.015,
      6.4 - Math.sin(limitar(capitulo) * Math.PI) * 0.5,
    );
    camara.lookAt(suave.x * 0.05, 0.16 - subida * 0.12, 0);

    if (hayPuntero && !quieta) {
      rayo.set(suave.x, suave.y, 0.5).unproject(camara).sub(camara.position).normalize();
      comunes.raton.value.copy(camara.position).addScaledVector(rayo, (0.1 - camara.position.z) / rayo.z);
    }
    compositor.render();
  }
  requestAnimationFrame(cuadro);

  return {
    pausar(si) {
      pausada = si;
    },
    cambiarLuz(nombre) {
      const { rampa, acento } = LUCES[nombre];
      (['sombra', 'media', 'clara', 'blanco'] as const).forEach((tono, i) => {
        revelado.uniforms[tono].value.copy(aVector(rampa[i]));
      });
      revelado.uniforms.acento.value.copy(aVector(acento));
    },
  };
}

type Uniformes = Record<string, THREE.IUniform>;

function crearCielo(uniforms: Uniformes): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.SphereGeometry(90, 48, 32),
    new THREE.ShaderMaterial({ uniforms, vertexShader: glsl.cieloVertice, fragmentShader: glsl.cieloFragmento, side: THREE.BackSide, depthWrite: false }),
  );
}

function crearMar(uniforms: Uniformes): THREE.Mesh {
  const mar = new THREE.Mesh(
    new THREE.PlaneGeometry(180, 180),
    new THREE.ShaderMaterial({ uniforms, vertexShader: glsl.marVertice, fragmentShader: glsl.marFragmento, depthWrite: false }),
  );
  mar.rotation.x = -Math.PI / 2;
  mar.position.y = NIVEL_DEL_MAR;
  return mar;
}

/** Malla con el relieve del retrato sobre la que se proyecta la foto. */
function crearSuperficie(relieve: Uint16Array, uniforms: Uniformes): THREE.Mesh {
  const columnas = 160;
  const filas = 104;
  const geometria = new THREE.PlaneGeometry(1, 1, columnas - 1, filas - 1);
  const posicion = geometria.attributes.position;
  const uv = geometria.attributes.uv;
  const opacidad = new Float32Array(posicion.count);
  for (let i = 0; i < posicion.count; i++) {
    const x = 170 + ((i % columnas) / (columnas - 1)) * 470;
    const y = (Math.floor(i / columnas) / (filas - 1)) * 520;
    posicion.setXYZ(i, aEscenaX(x), aEscenaY(y), profundidadEn(relieve, x, y) - 0.02);
    uv.setXY(i, (x + 0.5) / FOTO.ancho, 1 - (y + 0.5) / FOTO.alto);
    opacidad[i] = 1 - limitar((y - 300) / 190);
  }
  geometria.setAttribute('opacidad', new THREE.BufferAttribute(opacidad, 1));
  geometria.computeVertexNormals();
  const malla = new THREE.Mesh(
    geometria,
    new THREE.ShaderMaterial({
      uniforms, vertexShader: glsl.superficieVertice, fragmentShader: glsl.superficieFragmento,
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
  malla.frustumCulled = false;
  malla.renderOrder = 1;
  return malla;
}

function geometriaParticulas(datos: DatosParticulas): THREE.BufferGeometry {
  const geometria = new THREE.BufferGeometry();
  const atributo = (nombre: string, valores: Float32Array, n: number) =>
    geometria.setAttribute(nombre, new THREE.BufferAttribute(valores, n));
  atributo('retrato', datos.retrato, 4);
  atributo('normalRetrato', datos.normal, 3);
  atributo('brillo', datos.brillo, 1);
  atributo('azar', datos.azar, 4);
  datos.formas.forEach((forma, i) => atributo(`forma${i + 1}`, forma, 4));
  geometria.setDrawRange(0, datos.brillo.length);
  return geometria;
}

function crearPuntos(geometria: THREE.BufferGeometry, uniforms: Uniformes, reflejo: boolean): THREE.Points {
  const puntos = new THREE.Points(
    geometria,
    new THREE.ShaderMaterial({
      uniforms, vertexShader: glsl.particulasVertice(reflejo), fragmentShader: glsl.particulasFragmento,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }),
  );
  puntos.frustumCulled = false;
  puntos.renderOrder = 2;
  return puntos;
}
