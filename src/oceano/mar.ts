import * as THREE from 'three';
import { GPUComputationRenderer, type Variable } from 'three/addons/misc/GPUComputationRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LUCES, aVector } from '../portada/escena/luces';
import { cieloFragmento, cieloVertice, reveladoFragmento, reveladoVertice } from '../portada/escena/sombreadores';
import { MITAD, ondas, posiciones, puntosFragmento, puntosVertice, velocidades } from './sombreadores';

const REJILLA_ONDAS = 256;
/** Paso fijo: la simulación va igual de rápido en una pantalla de 60 Hz que en una de 120. */
const PASO = 1 / 60;
/** Con esta rejilla y esta velocidad de onda, un paso entero sería inestable. */
const SUBPASOS = 2;

export type Golpe = { x: number; z: number; fuerza: number; radio: number };

type Particulas = {
  calculo: GPUComputationRenderer;
  posicion: Variable;
  velocidad: Variable;
  puntos: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
};

export class Mar {
  readonly camara = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  viento = 1;

  private readonly renderizador: THREE.WebGLRenderer;
  private readonly escena = new THREE.Scene();
  private readonly compositor: EffectComposer;
  private readonly revelado: ShaderPass;
  private readonly calculoOndas: GPUComputationRenderer;
  private readonly mapa: Variable;
  private particulas!: Particulas;
  private readonly golpes: Golpe[] = [];
  private readonly tiempo = { value: 0 };
  private pendiente = 0;
  private densidad = 1;

  constructor(lienzo: HTMLCanvasElement) {
    this.renderizador = new THREE.WebGLRenderer({ canvas: lienzo, powerPreference: 'high-performance' });
    if (!this.renderizador.extensions.has('EXT_color_buffer_float') && !this.renderizador.extensions.has('EXT_color_buffer_half_float')) {
      throw new Error('Esta tarjeta gráfica no puede escribir en texturas de coma flotante');
    }

    this.calculoOndas = new GPUComputationRenderer(REJILLA_ONDAS, REJILLA_ONDAS, this.renderizador);
    // Media precisión: todas las gráficas saben interpolarla
    this.calculoOndas.setDataType(THREE.HalfFloatType);
    this.mapa = this.calculoOndas.addVariable('mapa', ondas, this.calculoOndas.createTexture());
    this.mapa.minFilter = THREE.LinearFilter;
    this.mapa.magFilter = THREE.LinearFilter;
    this.calculoOndas.setVariableDependencies(this.mapa, [this.mapa]);
    Object.assign(this.mapa.material.uniforms, { golpe: { value: new THREE.Vector4(0, 0, 0, 1) }, paso: { value: PASO / SUBPASOS } });
    exigir(this.calculoOndas.init());

    this.escena.add(new THREE.Mesh(
      new THREE.SphereGeometry(90, 48, 32),
      new THREE.ShaderMaterial({
        uniforms: { tiempo: this.tiempo, eclipse: { value: new THREE.Vector3(0.06, 0.15, -1) }, fuerzaEclipse: { value: 0.95 } },
        vertexShader: cieloVertice, fragmentShader: cieloFragmento, side: THREE.BackSide, depthWrite: false,
      }),
    ));

    const { rampa, acento } = LUCES.cobre;
    this.revelado = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null }, tiempo: this.tiempo, apertura: { value: 1 }, resolucion: { value: new THREE.Vector2() },
        sombra: { value: aVector(rampa[0]) }, media: { value: aVector(rampa[1]) }, clara: { value: aVector(rampa[2]) },
        blanco: { value: aVector(rampa[3]) }, acento: { value: aVector(acento) },
      },
      vertexShader: reveladoVertice, fragmentShader: reveladoFragmento,
    });
    this.compositor = new EffectComposer(this.renderizador);
    this.compositor.addPass(new RenderPass(this.escena, this.camara));
    this.compositor.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.35, 0.7, 0.34));
    this.compositor.addPass(this.revelado);

    this.camara.position.set(0, 1.5, 6.5);
    this.camara.lookAt(0, 0.5, 0);
  }

  get total(): number {
    return this.particulas.puntos.geometry.drawRange.count;
  }

  /** Crea la nube con `lado` × `lado` partículas y libera la anterior. */
  poblar(lado: number): void {
    if (this.particulas) {
      this.escena.remove(this.particulas.puntos);
      this.particulas.puntos.geometry.dispose();
      this.particulas.puntos.material.dispose();
      this.particulas.calculo.dispose();
    }
    const calculo = new GPUComputationRenderer(lado, lado, this.renderizador);
    if (!this.renderizador.extensions.has('EXT_color_buffer_float')) calculo.setDataType(THREE.HalfFloatType);
    const velocidad = calculo.addVariable('velocidad', velocidades, calculo.createTexture());
    const posicion = calculo.addVariable('posicion', posiciones, calculo.createTexture());
    const comunes = { tiempo: this.tiempo, viento: { value: this.viento }, ondas: { value: null as THREE.Texture | null }, paso: { value: PASO } };
    for (const variable of [velocidad, posicion]) {
      calculo.setVariableDependencies(variable, [velocidad, posicion]);
      Object.assign(variable.material.uniforms, comunes);
    }
    exigir(calculo.init());

    const geometria = new THREE.BufferGeometry();
    const celdas = new Float32Array(lado * lado * 2);
    for (let i = 0; i < lado * lado; i++) {
      celdas[i * 2] = ((i % lado) + 0.5) / lado;
      celdas[i * 2 + 1] = (Math.floor(i / lado) + 0.5) / lado;
    }
    geometria.setAttribute('celda', new THREE.BufferAttribute(celdas, 2));
    geometria.setDrawRange(0, lado * lado);
    const puntos = new THREE.Points(
      geometria,
      new THREE.ShaderMaterial({
        uniforms: {
          ...comunes, posicion: { value: null }, velocidad: { value: null }, tamano: { value: 1 },
          // Más partículas, menos luz cada una: el brillo total no cambia
          exposicion: { value: Math.min(1.3, 0.8 * Math.pow(512 / lado, 1.1)) },
        },
        vertexShader: puntosVertice, fragmentShader: puntosFragmento,
        transparent: true, depthTest: false, depthWrite: false,
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }),
    );
    puntos.frustumCulled = false;
    this.escena.add(puntos);
    this.particulas = { calculo, posicion, velocidad, puntos };
    this.ajustarPuntos();
  }

  redimensionar(ancho: number, alto: number): void {
    this.densidad = Math.min(devicePixelRatio, 1.6);
    this.renderizador.setPixelRatio(this.densidad);
    this.renderizador.setSize(ancho, alto, false);
    this.compositor.setPixelRatio(this.densidad);
    this.compositor.setSize(ancho, alto);
    this.camara.aspect = ancho / alto;
    this.camara.fov = ancho / alto < 0.9 ? 52 : 34;
    this.camara.updateProjectionMatrix();
    this.revelado.uniforms.resolucion.value.set(ancho * this.densidad, alto * this.densidad);
    this.altoVista = alto;
    this.ajustarPuntos();
  }
  private altoVista = 600;

  private ajustarPuntos(): void {
    if (this.particulas) this.particulas.puntos.material.uniforms.tamano.value = ((this.altoVista * this.densidad) / 900) * 2.3;
  }

  /** Empuja el agua en un punto; la ecuación de ondas hace el resto. */
  golpear(golpe: Golpe): void {
    if (Math.abs(golpe.x) < MITAD && Math.abs(golpe.z) < MITAD && this.golpes.length < 12) this.golpes.push(golpe);
  }

  avanzar(dt: number): void {
    this.pendiente = Math.min(this.pendiente + dt, PASO * 3);
    while (this.pendiente >= PASO) {
      this.pendiente -= PASO;
      this.tiempo.value += PASO;
      this.simular();
    }
  }

  private simular(): void {
    const uniformeGolpe = this.mapa.material.uniforms.golpe.value as THREE.Vector4;
    for (let i = 0; i < SUBPASOS; i++) {
      const golpe = this.golpes.shift();
      if (golpe) uniformeGolpe.set(golpe.x, golpe.z, golpe.fuerza, golpe.radio);
      else uniformeGolpe.set(0, 0, 0, 1);
      this.calculoOndas.compute();
    }
    const { calculo, posicion, velocidad, puntos } = this.particulas;
    const texturaOndas = this.calculoOndas.getCurrentRenderTarget(this.mapa).texture;
    for (const material of [posicion.material, velocidad.material, puntos.material]) {
      material.uniforms.ondas.value = texturaOndas;
      material.uniforms.viento.value = this.viento;
    }
    calculo.compute();
    puntos.material.uniforms.posicion.value = calculo.getCurrentRenderTarget(posicion).texture;
    puntos.material.uniforms.velocidad.value = calculo.getCurrentRenderTarget(velocidad).texture;
  }

  pintar(): void {
    this.compositor.render();
  }
}

function exigir(error: string | null): void {
  if (error) throw new Error(error);
}
