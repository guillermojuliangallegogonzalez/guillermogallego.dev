import { NIVEL_DEL_MAR } from './medidas';

/**
 * Toda la escena se pinta en dos canales: rojo = luz principal, verde = luz de
 * acento. El color aparece al final, en el revelado, así que la imagen entera
 * vive siempre en una sola gama.
 */

const MAR = NIVEL_DEL_MAR.toFixed(2);

const RUIDO = /* glsl */ `
float azar21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float ruido(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(azar21(i), azar21(i + vec2(1, 0)), f.x), mix(azar21(i + vec2(0, 1)), azar21(i + vec2(1, 1)), f.x), f.y);
}
float nubes(vec2 p) {
  float suma = 0., peso = .5;
  for (int i = 0; i < 5; i++) { suma += peso * ruido(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; peso *= .5; }
  return suma;
}`;

/** Cielo con eclipse. El mar usa la misma función para calcular lo que refleja. */
const CIELO = /* glsl */ `
uniform vec3 eclipse;
uniform float tiempo, fuerzaEclipse;
vec2 cielo(vec3 dir) {
  float altura = max(dir.y, 0.);
  vec2 plano = vec2(dir.x / max(-dir.z, .2), dir.y);
  float n = nubes(plano * vec2(2.2, 7.) + vec2(tiempo * .012, -tiempo * .004));
  float bruma = (.055 + .13 * n) * exp(-altura * 7.) + .02 * exp(-altura * 1.5);

  vec3 centro = normalize(eclipse);
  float borde = acos(clamp(dot(dir, centro), -1., 1.)) - .215;
  vec3 desde = dir - centro;
  float angulo = atan(desde.y, desde.x + 1e-5);
  float iluminado = .1 + .9 * pow(max(.5 + .5 * cos(angulo - 2.55), 0.), 2.2);
  float dentro = smoothstep(.0035, -.0035, borde);
  float rayos = .75 + .5 * nubes(vec2(cos(angulo), sin(angulo)) * 3. + tiempo * .03);
  float corona = (1. - dentro) * (exp(-max(borde, 0.) * 26.) * .42 + exp(-max(borde, 0.) * 7.) * .17) * rayos;

  float luz = bruma * mix(1., .12, dentro) + (exp(-abs(borde) * 420.) * 1.5 + corona * .2) * iluminado * fuerzaEclipse;
  float acento = (exp(-abs(borde) * 120.) * 1.1 + corona * 1.25) * iluminado * fuerzaEclipse;
  return clamp(vec2(luz, acento), 0., 20.);
}`;

/** Iluminación del retrato y barrido lateral con el que aparece y se deshace. */
const RETRATO = /* glsl */ `
float barrido(float x, float y) { return clamp((x + y * .22 + .95) / 1.9, 0., 1.); }
float presencia(vec2 p, float avance, float entrada, float grano) {
  float q = max(avance, (1. - entrada) * .62) - .30 * (1. - barrido(p.x, p.y));
  return 1. - smoothstep(-.035, .05, q - .04 + (grano - .5) * .09);
}
vec2 iluminar(float brillo, vec3 normal, vec3 foco, float x) {
  float lado = clamp(.5 - x * .42 * sign(-foco.x + .001) * min(1., abs(foco.x) * 1.4), 0., 1.);
  float piel = pow(smoothstep(.015, 1.02, brillo) * .35 + brillo * .65, 1.22) * mix(.6, .98, lado);
  float eclipseEnPiel = smoothstep(.42, -.5, x) * (.55 + .45 * smoothstep(-.2, .6, -normal.x));
  return vec2(-log(1. - min(piel, .95)) / 1.5 * (1. - .5 * eclipseEnPiel), pow(brillo, 1.25) * (.1 + .95 * eclipseEnPiel));
}
vec3 girar(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }`;

export const cieloVertice = /* glsl */ `
varying vec3 direccion;
void main() {
  direccion = (modelMatrix * vec4(position, 0.)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

export const cieloFragmento = /* glsl */ `${RUIDO}${CIELO}
varying vec3 direccion;
void main() { gl_FragColor = vec4(cielo(normalize(direccion)), 0., 1.); }`;

export const marVertice = /* glsl */ `
varying vec3 mundo;
void main() {
  mundo = (modelMatrix * vec4(position, 1.)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(mundo, 1.);
}`;

export const marFragmento = /* glsl */ `${RUIDO}${CIELO}
varying vec3 mundo;
float ola(vec2 p) { return nubes(p + vec2(tiempo * .05, tiempo * .09)) + .5 * nubes(p * 2.7 - vec2(tiempo * .11, -tiempo * .05)); }
void main() {
  vec3 mirada = mundo - cameraPosition;
  float distancia = length(mirada);
  mirada /= distancia;
  vec2 p = mundo.xz * vec2(.9, 1.7);
  float e = .03;
  float a = ola(p);
  float fuerza = .085 / (1. + distancia * .035);
  vec3 normal = normalize(vec3(-(ola(p + vec2(e, 0.)) - a) / e * fuerza, 1., -(ola(p + vec2(0., e)) - a) / e * fuerza * 1.5));
  vec3 rebote = reflect(mirada, normal);
  rebote.y = abs(rebote.y);
  float fresnel = .04 + .96 * pow(clamp(1. - dot(-mirada, normal), 0., 1.), 5.);
  vec2 agua = cielo(normalize(rebote)) * fresnel * .95 + .004;
  vec2 horizonte = cielo(normalize(vec3(mirada.x, .004, mirada.z)));
  float niebla = (1. - exp(-distancia * .028)) * .75;
  gl_FragColor = vec4(mix(agua, horizonte * .8, niebla), 0., 1.);
}`;

/** Superficie con la foto real: garantiza el parecido bajo las partículas. */
export const superficieVertice = /* glsl */ `${RETRATO}
attribute float opacidad;
uniform float giro, escala;
uniform vec3 lugar;
varying float vOpacidad;
varying vec2 vUv;
varying vec3 vNormal, vPunto;
void main() {
  vUv = uv; vOpacidad = opacidad; vPunto = position;
  vNormal = girar(normal, giro * .8);
  gl_Position = projectionMatrix * viewMatrix * vec4(girar(position, giro * .8) * escala + lugar, 1.);
}`;

export const superficieFragmento = /* glsl */ `${RUIDO}${RETRATO}
uniform sampler2D foto;
uniform float capitulo, entrada;
uniform vec3 foco;
varying float vOpacidad;
varying vec2 vUv;
varying vec3 vNormal, vPunto;
void main() {
  vec2 muestra = texture2D(foto, vUv).rg;
  float avance = min(abs(capitulo), abs(capitulo - 5.));
  float grano = nubes(vUv * 38.) * .7 + azar21(floor(vUv * vec2(800., 628.))) * .3;
  float alfa = smoothstep(.3, .85, muestra.g) * presencia(vPunto.xy, avance, entrada, grano) * smoothstep(grano - .25, grano + .25, vOpacidad * 1.6 - .3);
  vec3 normal = normalize(vNormal);
  if (normal.z < 0.) normal = -normal;
  gl_FragColor = vec4(iluminar(muestra.r, normal, foco, vPunto.x), 0., alfa);
}`;

/** Con `reflejo`, las mismas partículas se pintan boca abajo y onduladas sobre el agua. */
export const particulasVertice = (reflejo: boolean): string => /* glsl */ `${RETRATO}
attribute vec4 retrato, forma1, forma2, forma3, forma4, azar;
attribute vec3 normalRetrato;
attribute float brillo;
uniform float tiempo, capitulo, entrada, tamano, giro, escala;
uniform vec3 raton, foco, lugar;
varying vec2 vLuz;

vec3 turbulencia(vec3 p) {
  return .5 * vec3(
    sin(p.y * 1.7 + tiempo * .4) + sin(p.z * 2.3 - tiempo * .3),
    sin(p.z * 1.9 + tiempo * .35) + sin(p.x * 2.1 + tiempo * .2),
    sin(p.x * 1.6 - tiempo * .25) + sin(p.y * 2.4 + tiempo * .3));
}

vec3 enRetrato(out vec2 luz) {
  vec3 p = retrato.xyz;
  float angulo = giro * .8;
  vec3 normal = girar(normalRetrato, angulo);
  float tapada = presencia(p.xy, min(abs(capitulo), abs(capitulo - 5.)), entrada, azar.x) * smoothstep(-.35, .25, p.y);
  luz = iluminar(brillo, normal, foco, p.x) * smoothstep(-.62, -.05, p.y) * mix(.3, .035, tapada);
  float vida = fract(tiempo * (.05 + .05 * azar.x) + azar.y);
  if (azar.z < smoothstep(.25, -.95, p.y) * .9) {          // arena que cae al agua
    p.y -= vida * vida * (.2 + 1.1 * azar.w);
    p.xz += (azar.xy - .5) * vida * .35;
    luz *= 1. - vida * .8;
  } else if (azar.z > .95) {                               // motas que se lleva el viento
    p += vec3(.5 + azar.x, .25 + .5 * azar.w, -.3) * vida * 1.1 + turbulencia(p * 1.3 + vida) * .28 * vida;
    luz = iluminar(max(brillo, .35), normal, foco, p.x) * (1. - vida) * smoothstep(0., .12, vida) * .75;
  }
  return girar(p, angulo);
}

vec3 enOceano(out vec2 luz) {
  vec3 p = forma4.xyz;
  float alto = sin(p.x * .55 + p.z * .75 + tiempo * .7) * .26 + sin(p.x * 1.25 - p.z * .5 + tiempo * 1.05) * .12
    + sin(p.z * 1.9 + p.x * .4 - tiempo * 1.3) * .07 + sin(p.x * 3.1 + p.z * 2.4 + tiempo * 1.7) * .025;
  p.y += alto;
  luz = vec2(.1 + pow(clamp(.5 + alto * 1.5, 0., 1.), 3.) * 1.15, pow(clamp(alto * 2.2 - .35, 0., 1.), 2.) * 1.1);
  luz *= smoothstep(-9.5, -5., p.z) * (.12 + .88 * smoothstep(-2.6, 1.4, p.x + p.z * .12));
  return p;
}

vec3 enFigura(vec4 q, float angulo, float fuerzaLuz, float fuerzaAcento, out vec2 luz) {
  float acento = step(1.9, q.w), b = q.w - 2. * acento;
  vec3 p = girar(q.xyz, giro + angulo);
  luz = mix(vec2(b * fuerzaLuz * (.6 + .9 * smoothstep(-1.4, 1.2, p.z)), 0.), vec2(b * .12, b * fuerzaAcento), acento);
  return p;
}

vec3 colocar(int i, out vec2 luz) {
  if (i == 1) return enFigura(forma1, -.42, .26, .62, luz);
  if (i == 2) return enFigura(forma2, .62, .17, .42, luz);
  if (i == 3) return enFigura(forma3, tiempo * .16, .26, .62, luz);
  if (i == 4) return enOceano(luz);
  return enRetrato(luz);
}

void main() {
  float s = clamp(capitulo, 0., 5.);
  int i = int(min(floor(s), 4.));
  float f = s - float(i);
  vec2 luzA, luzB;
  vec3 a = colocar(i, luzA), b = colocar(i + 1, luzB);
  float lado = barrido(retrato.x, retrato.y);

  // Cada partícula sale con su propio retraso; el retrato, barrido de lado
  float retraso = azar.x * .34 + .14 * clamp(a.y * .3 + .5, 0., 1.), duracion = .5;
  if (i == 0) retraso = .30 * (1. - lado) + azar.x * .07;
  if (i == 4) { retraso = .12 + .30 * lado + azar.x * .07; duracion = .48; }
  float k = smoothstep(retraso, retraso + duracion, f);
  k = k * k * (3. - 2. * k);
  vec3 p = mix(a, b, k);
  float vuelo = sin(k * 3.14159);
  p += turbulencia(p * 1.1 + azar.w * 1.6) * vuelo * (.75 + azar.y * .7 + (i == 0 || i == 4 ? .7 : 0.));
  p.y += vuelo * .22;
  vLuz = mix(luzA, luzB, k) * (1. - .35 * vuelo);

  // Entrada: las partículas suben desde el mar
  float turno = .42 * lado + azar.x * .06;
  float falta = 1. - smoothstep(turno, turno + .5, entrada);
  if (falta > 0.) {
    float radio = sqrt(-2. * log(azar.x * .98 + .01)), angulo = 6.2832 * azar.y, q = 1. - falta;
    vec3 origen = vec3(radio * cos(angulo) * 2.4, ${MAR} + .02, radio * sin(angulo) * 1.5 - .6);
    p = mix(origen, p, q * q * (3. - 2. * q));
    p += turbulencia(p + azar.z) * falta * q * 1.6;
    vLuz *= .02 + .98 * q;
  }

  float enMar = (i == 4 ? 1. - k : 0.) + (i == 3 ? k : 0.);
  float enCara = (i == 0 ? 1. - k : 0.) + (i == 4 ? k : 0.);
  vec3 w = p * mix(mix(escala * .8, escala, enCara), 1., enMar) + lugar * (1. - enMar);

  // El cursor remueve lo que tiene cerca
  vec2 alRaton = w.xy - raton.xy;
  float cerca = exp(-dot(alRaton, alRaton) * 16.) * (1. - enMar);
  w += turbulencia(w * 5. + tiempo * 1.2 + azar.w) * cerca * .05 * step(.35, azar.x);
  w.xy += alRaton * cerca * .10;
  vLuz.y += vLuz.x * cerca * .35;

  float sobreAgua = w.y - (${MAR});
  if (sobreAgua < 0.) vLuz *= 0.;
  ${reflejo ? /* glsl */ `
  w.y = ${MAR} - sobreAgua;
  w.x += (sin(w.y * 34. + tiempo * 1.6) + sin(w.y * 71. - tiempo * 2.3 + w.x * 5.)) * .018 * (1. + sobreAgua * 1.4);
  vLuz *= .3 * exp(-sobreAgua * .75) * (1. - enMar);` : ''}
  vec4 vista = viewMatrix * vec4(w, 1.);
  gl_Position = projectionMatrix * vista;
  gl_PointSize = clamp(tamano * (.75 + .75 * azar.w) * (6.4 / -vista.z), 1., 9.);
}`;

export const particulasFragmento = /* glsl */ `
uniform float exposicion;
varying vec2 vLuz;
void main() {
  vec2 luz = vLuz * smoothstep(.5, .12, length(gl_PointCoord - .5)) * exposicion;
  // Un valor no válido se extendería por toda la imagen en el resplandor
  if (!(luz.x >= 0. && luz.x < 50. && luz.y >= 0. && luz.y < 50.)) discard;
  gl_FragColor = vec4(luz, 0., 1.);
}`;

export const reveladoVertice = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

/** Convierte los dos canales de luz en la gama elegida, con viñeta y grano. */
export const reveladoFragmento = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 sombra, media, clara, blanco, acento;
uniform float tiempo, apertura;
uniform vec2 resolucion;
varying vec2 vUv;
float azar(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 gama(float k) { return k < .16 ? mix(sombra, media, k / .16) : k < .5 ? mix(media, clara, (k - .16) / .34) : mix(clara, blanco, (k - .5) / .5); }
vec3 revelar(vec2 luz) {
  float k = 1. - exp(-luz.x * 1.5);
  k = smoothstep(0., 1., k) * .25 + k * .75;
  float a = 1. - exp(-luz.y * 1.25);
  vec3 tinte = mix(vec3(1.), acento * .5 + .56, min(a * 1.3, .85));
  return 1. - (1. - gama(clamp(k, 0., 1.)) * tinte) * (1. - acento * a * .9);
}
void main() {
  vec2 d = vUv - .5;
  float r = dot(d, d);
  vec2 lente = d * r * .011;
  vec3 color = vec3(
    revelar(texture2D(tDiffuse, vUv + lente).rg).r,
    revelar(texture2D(tDiffuse, vUv).rg).g,
    revelar(texture2D(tDiffuse, vUv - lente).rg).b);
  color = mix(color, sombra * .75, smoothstep(.12, .62, r) * .75);
  color += (azar(vUv * resolucion + fract(tiempo * 7.) * 91.) - .5) * .045 * (1. - .5 * color);
  gl_FragColor = vec4(color * apertura, 1.);
}`;
