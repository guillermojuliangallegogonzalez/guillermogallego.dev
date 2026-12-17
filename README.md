# guillermogallego.dev

El código de [mi portfolio](https://www.guillermogallego.dev): una portada en 3D y cuatro proyectos que se abren y se prueban en el navegador, sin instalar nada.

<p>
  <a href="https://www.guillermogallego.dev/proyectos/sql/"><img src="docs/sql.webp" width="49%" alt="La base de datos SQL con el camino de una consulta dibujado sobre el índice"></a>
  <a href="https://www.guillermogallego.dev/proyectos/turnos/"><img src="docs/turnos.webp" width="49%" alt="El planificador de turnos con la cuadrícula de dos semanas"></a>
  <a href="https://www.guillermogallego.dev/proyectos/pizarra/"><img src="docs/pizarra.webp" width="49%" alt="Las dos pizarras sincronizadas, una junto a otra"></a>
  <a href="https://www.guillermogallego.dev/proyectos/oceano/"><img src="docs/oceano.webp" width="49%" alt="El océano de partículas"></a>
</p>

| Proyecto | Qué hace | Dónde empezar a leer |
| --- | --- | --- |
| [Base de datos SQL](#base-de-datos-sql) | Ejecuta consultas y dibuja el camino por el índice | [`src/sql/motor/planificador.ts`](src/sql/motor/planificador.ts) |
| [Turnos](#turnos-que-se-cuadran) | Cuadra los turnos de un equipo con un algoritmo propio | [`turnos/src/app/motor/optimizar.ts`](turnos/src/app/motor/optimizar.ts) |
| [Pizarra](#pizarra-sin-conexión) | Junta los cambios de dos personas que han perdido la conexión | [`src/pizarra/crdt/replica.ts`](src/pizarra/crdt/replica.ts) |
| [Océano](#océano-en-la-gpu) | Simula hasta un millón de partículas en la tarjeta gráfica | [`src/oceano/mar.ts`](src/oceano/mar.ts) |

La portada enlaza también tres proyectos con su propio repositorio: [La última entrada](https://github.com/guillermojuliangallegogonzalez/ultima-entrada) (Spring Boot), [Grafo de señales](https://github.com/guillermojuliangallegogonzalez/grafo-de-senales) (Angular) y [Revisor de PL/SQL](https://github.com/guillermojuliangallegogonzalez/revisor-plsql).

## Arrancar

Hace falta Node 22 o posterior.

```bash
npm install
npm run dev      # compila los turnos (Angular) y abre Vite en http://localhost:5173
npm test         # pruebas de SQL, pizarra y turnos
npm run build    # comprueba los tipos y compila todo en dist/
```

## Base de datos SQL

Un motor en TypeScript, sin librerías: analizador de descenso recursivo, índices en árbol B+, estadísticas, planificador por costes y ejecución fila a fila.

- **Elige el plan por lo que cuesta.** Estima cuántas filas cumplen la condición y cuántas páginas hay que leer por cada camino. A veces decide no usar el índice, y la página enseña por qué.
- **Las cifras se miden.** Cada operador suma uno al abrir una página o un nodo. El dibujo usa los nodos que la consulta ha visitado.
- **Se prueba contra otra implementación.** 400 filtros y 120 uniones generados al azar deben dar lo mismo que funciones de JavaScript que no usan el motor.

**Límites:** vive en memoria, no tiene transacciones y solo admite `INNER JOIN`.

## Turnos que se cuadran

Una aplicación Angular con señales y sin zone.js. El algoritmo corre en un Web Worker para que la página responda mientras busca.

- **Recocido simulado con evaluación incremental.** Cada cambio recalcula solo el entorno que toca, no el cuadrante entero.
- **Detecta casos imposibles antes de buscar.** Aplica el teorema de Hall a cada día y dice con nombres quién falta.
- **Misma semilla, mismo resultado.** La búsqueda termina tras un número fijo de cambios, sin mirar el reloj.

**Límites:** encuentra buenas soluciones, pero no demuestra que sean las mejores.

## Pizarra sin conexión

Un CRDT propio: cada copia trabaja sola y, al volver la red, todas acaban igual aunque los mensajes lleguen tarde, repetidos o desordenados.

- **Relojes de Lamport** para decidir quién gana, propiedad a propiedad. Si una persona mueve una nota y otra le cambia el color, se conservan las dos cosas.
- **Vector de versión** para enviar solo las operaciones que faltan.
- **Deshacer sin pisar a nadie.** Nunca cambia un valor que haya escrito otra persona.

**Límites:** no hay servidor. La red entre las dos pizarras está simulada y la sincronización real es entre pestañas del mismo navegador.

## Océano en la GPU

Dos simulaciones en GLSL: una ecuación de ondas sobre una rejilla de 256 × 256 y hasta 1.048.576 partículas que flotan en ella y saltan como espuma.

- **Los datos no vuelven a JavaScript.** Posiciones y velocidades viven en texturas que se leen y se escriben por turnos.
- **Paso de tiempo fijo,** para que el mar vaya igual de rápido a 60 Hz que a 120.

**Límites:** es un mapa de alturas, así que no hay olas que rompan. Los programas de la tarjeta gráfica no tienen pruebas automáticas.

## Cómo está organizado

```text
index.html            portada
src/portada/          escena 3D de la portada (Three.js y GLSL)
src/sql/              motor SQL y su interfaz
src/pizarra/          CRDT, sincronización y dibujo
src/oceano/           simulación en la GPU
turnos/               aplicación Angular independiente
proyectos/            páginas de cada proyecto, con su explicación completa
herramientas/         compila los turnos y los deja junto al resto
```

Los motores de SQL, turnos y pizarra están separados de su interfaz y no saben nada de la página, así que se prueban solos.

## Contacto

Guillermo Gallego, desarrollador full stack en Málaga. [Web](https://www.guillermogallego.dev) · [LinkedIn](https://www.linkedin.com/in/guillermo-juli%C3%A1n-gallego-gonz%C3%A1lez/) · [Correo](mailto:guillermojulian.gallegogonzalez@gmail.com)
