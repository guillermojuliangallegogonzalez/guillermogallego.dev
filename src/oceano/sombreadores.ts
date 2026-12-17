/** Medio lado del mar simulado, en unidades de la escena. */
export const MITAD = 7;

/** Oleaje de fondo: cuatro olas de Gerstner. Devuelve desplazamiento en xyz. */
const OLEAJE = /* glsl */ `
#define MITAD ${MITAD.toFixed(1)}
uniform float tiempo, viento;
vec3 gerstner(vec2 p, vec2 dir, float largo, float alto) {
  float k = 6.28318 / largo;
  float fase = k * dot(normalize(dir), p) - sqrt(9.8 * k) * .42 * tiempo;
  return vec3(normalize(dir) * cos(fase) * alto * .7, sin(fase) * alto).xzy;
}
vec3 oleaje(vec2 p) {
  return viento * (gerstner(p, vec2(1., .35), 6.2, .27) + gerstner(p, vec2(.7, 1.), 3.7, .15)
    + gerstner(p, vec2(-.4, 1.), 2.1, .065) + gerstner(p, vec2(1., -.6), 1.2, .03));
}
vec2 aMapa(vec2 p) { return p / (2. * MITAD) + .5; }`;

/** Ecuación de ondas en una rejilla: x = altura, y = velocidad. */
export const ondas = /* glsl */ `
uniform vec4 golpe;      // xy = lugar, z = fuerza, w = radio
uniform float paso;
const float VELOCIDAD = 2.4;
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy, e = 1. / resolution.xy;
  vec2 aqui = texture2D(mapa, uv).xy;
  float vecinos = texture2D(mapa, uv + vec2(e.x, 0.)).x + texture2D(mapa, uv - vec2(e.x, 0.)).x
    + texture2D(mapa, uv + vec2(0., e.y)).x + texture2D(mapa, uv - vec2(0., e.y)).x;
  float celda = ${(MITAD * 2).toFixed(1)} * e.x;
  float aceleracion = VELOCIDAD * VELOCIDAD * (vecinos - 4. * aqui.x) / (celda * celda);

  vec2 punto = (uv - .5) * ${(MITAD * 2).toFixed(1)};
  float d = length(punto - golpe.xy) / golpe.w;
  float velocidad = aqui.y + aceleracion * paso + golpe.z * (1. - d * d) * exp(-d * d);

  // Cerca del borde se amortigua más, para que las ondas no reboten
  vec2 b = min(uv, 1. - uv);
  float orilla = smoothstep(0., .12, min(b.x, b.y));
  velocidad *= mix(.90, .9965, orilla);
  float altura = (aqui.x + velocidad * paso) * mix(.95, .9995, orilla);
  gl_FragColor = vec4(clamp(altura, -2., 2.), clamp(velocidad, -14., 14.), 0., 1.);
}`;

const AZAR = /* glsl */ `
float azar(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 casa(vec2 uv) { return (uv + (vec2(azar(uv * 917.), azar(uv * 533. + 7.)) - .5) / resolution.xy - .5) * 2. * MITAD; }`;

/** Cada partícula flota pegada a la superficie o vuela como espuma (velocidad.w = 1). */
export const velocidades = /* glsl */ `${OLEAJE}${AZAR}
uniform sampler2D ondas;
uniform float paso;
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(posicion, uv), v = texture2D(velocidad, uv);
  vec2 origen = casa(uv);
  vec3 ola = oleaje(origen);
  vec2 onda = texture2D(ondas, aMapa(origen)).xy;
  float superficie = ola.y + onda.x;

  if (v.w > .5) {
    v.y -= 6.5 * paso;
    v.xyz *= 1. - .55 * paso;
    if (p.y < superficie && v.y < 0.) v = vec4(0.);
  } else {
    // La superficie sube más deprisa de lo que el agua puede seguirla: salta espuma
    float suerte = azar(uv * 311. + fract(tiempo) * 17.);
    if (onda.y > 1.1 && suerte < .16) {
      vec2 e = vec2(1. / 256., 0.);
      vec2 cuesta = vec2(texture2D(ondas, aMapa(origen) + e).x - texture2D(ondas, aMapa(origen) - e).x,
                         texture2D(ondas, aMapa(origen) + e.yx).x - texture2D(ondas, aMapa(origen) - e.yx).x);
      vec3 disperso = vec3(azar(uv * 71. + tiempo), azar(uv * 113. + tiempo), azar(uv * 29. + tiempo)) - .5;
      v = vec4(-cuesta.x * 3. + disperso.x * .9, onda.y * (.55 + .75 * suerte * 6.) + disperso.y * .4, -cuesta.y * 3. + disperso.z * .9, 1.);
    } else v = vec4(0.);
  }
  gl_FragColor = v;
}`;

export const posiciones = /* glsl */ `${OLEAJE}${AZAR}
uniform sampler2D ondas;
uniform float paso;
void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 p = texture2D(posicion, uv), v = texture2D(velocidad, uv);
  if (v.w > .5) {
    gl_FragColor = vec4(p.xyz + v.xyz * paso, min(p.w + paso * 3., 1.));
    return;
  }
  vec2 origen = casa(uv);
  vec3 ola = oleaje(origen);
  float onda = texture2D(ondas, aMapa(origen)).x;
  vec3 destino = vec3(origen.x + ola.x, ola.y + onda, origen.y + ola.z);
  // p.w recuerda si viene de volar, para volver a su sitio sin dar un salto
  float prisa = mix(1., 1. - exp(-9. * paso), smoothstep(0., .2, p.w));
  gl_FragColor = vec4(mix(p.xyz, destino, prisa), max(0., p.w - paso * 1.2));
}`;

export const puntosVertice = /* glsl */ `${OLEAJE}
uniform sampler2D posicion, velocidad, ondas;
uniform float tamano;
attribute vec2 celda;
varying vec2 vLuz;
void main() {
  vec4 p = texture2D(posicion, celda), v = texture2D(velocidad, celda);
  vec2 onda = texture2D(ondas, aMapa(p.xz)).xy;
  vec2 e = vec2(1. / 256., 0.);
  float cuestaZ = texture2D(ondas, aMapa(p.xz) + e.yx).x - texture2D(ondas, aMapa(p.xz) - e.yx).x;
  float cuestaX = texture2D(ondas, aMapa(p.xz) + e).x - texture2D(ondas, aMapa(p.xz) - e).x;
  // Pendiente del oleaje de fondo hacia el eclipse
  float pendiente = (oleaje(p.xz + vec2(0., .08)).y - oleaje(p.xz - vec2(0., .08)).y) / .16;
  float alto = p.y / max(.5, viento * .45 + .12);

  float cresta = pow(clamp(.44 + alto * .56, 0., 1.), 2.8);
  float brillo = .035 + cresta * .95 + clamp(-cuestaZ * 7. - cuestaX * 4., 0., 1.2);
  float borde = smoothstep(MITAD, MITAD * .72, max(abs(p.x), abs(p.z)));

  // Camino de luz: el cobre cae bajo el eclipse, en lo que mira hacia él y en la espuma
  float camino = exp(-pow((p.x + .95 + p.z * .10) / (1.0 + (MITAD - p.z) * .10), 2.));
  float acento = camino * (clamp(pendiente * 1.5 + .12, 0., 1.2) * .75 + cresta * .55)
    + clamp(onda.x * 1.6, 0., 1.) * .7 + v.w * .9;
  vLuz = vec2(brillo * (1. - .35 * camino) + v.w * .5, acento) * borde;

  vec4 vista = viewMatrix * vec4(p.xyz, 1.);
  gl_Position = projectionMatrix * vista;
  gl_PointSize = clamp(tamano * (1. + v.w * .35) * 6. / -vista.z, 1., 8.);
}`;

export const puntosFragmento = /* glsl */ `
uniform float exposicion;
varying vec2 vLuz;
void main() {
  vec2 luz = vLuz * smoothstep(.5, .1, length(gl_PointCoord - .5)) * exposicion;
  if (!(luz.x >= 0. && luz.x < 50. && luz.y >= 0. && luz.y < 50.)) discard;
  gl_FragColor = vec4(luz, 0., 1.);
}`;
