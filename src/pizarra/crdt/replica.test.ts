import { describe, expect, it } from 'vitest';
import { azarConSemilla } from '../red/azar';
import type { Operacion } from './operaciones';
import { Replica } from './replica';
import { aTexto, desdeTexto } from './serie';

const sincronizar = (a: Replica, b: Replica): void => {
  b.recibir(a.faltantes(b.version));
  a.recibir(b.faltantes(a.version));
};

const barajar = <T>(lista: readonly T[], azar: () => number): T[] => {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1));
    [copia[i], copia[j]] = [copia[j]!, copia[i]!];
  }
  return copia;
};

/** Todo lo observable, para que un fallo enseñe la diferencia y no solo dos huellas distintas. */
const estado = (r: Replica) => r.documento.visibles().map((o) => ({
  id: o.id, puntos: o.puntos, registros: o.registros, lapidas: [...o.lapidas].sort(),
}));

/** Un cambio cualquiera sobre lo que esa réplica tiene a la vista. */
function cambioAlAzar(r: Replica, azar: () => number): void {
  const visibles = r.documento.visibles();
  const uno = visibles[Math.floor(azar() * visibles.length)];
  const n = () => Math.floor(azar() * 800);
  const dado = azar();
  if (!uno || dado < 0.2) r.crearNota([n(), n()], `nota ${n()}`, 'cobre');
  else if (dado < 0.35) r.alargarTrazo(r.crearTrazo('hueso'), [n(), n(), 5]);
  else if (dado < 0.5 && uno.forma === 'trazo' && uno.autor === r.id) r.alargarTrazo(uno.id, [n(), n(), 4, n(), n(), 3]);
  else if (dado < 0.65) r.poner(uno.id, 'posicion', [n(), n()]);
  else if (dado < 0.72) r.poner(uno.id, 'texto', `texto ${n()}`);
  else if (dado < 0.78) r.poner(uno.id, 'color', azar() < 0.5 ? 'petroleo' : 'hueso');
  else if (dado < 0.84) r.traerAlFrente(uno.id);
  else if (dado < 0.92) r.borrar([uno.id]);
  else r.deshacer();
}

/** Tres réplicas que trabajan con particiones al azar y al final no se han puesto del todo de acuerdo. */
function sesionAlAzar(semilla: number): Replica[] {
  const azar = azarConSemilla(semilla);
  const replicas = ['ana', 'leo', 'mar'].map((id) => new Replica(id));
  for (let i = 0; i < 180; i++) {
    cambioAlAzar(replicas[Math.floor(azar() * 3)]!, azar);
    if (azar() < 0.08) {
      const [a, b] = barajar(replicas, azar) as [Replica, Replica];
      // Entrega a medias, en desorden y con repetidos.
      const faltan = a.faltantes(b.version).filter(() => azar() < 0.8);
      b.recibir(barajar([...faltan, ...faltan.slice(0, 5)], azar));
    }
  }
  return replicas;
}

describe('convergencia', () => {
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('tres réplicas acaban iguales (semilla %i)', (semilla) => {
    const azar = azarConSemilla(semilla * 7919);
    const replicas = sesionAlAzar(semilla);
    const todas = replicas.flatMap((r) => r.faltantes({}));
    for (const r of replicas) {
      // De una en una, barajadas y con cada operación repetida tantas veces como réplicas la tengan.
      for (const op of barajar(todas, azar)) r.recibir([op]);
      expect(r.esperando).toBe(0);
    }
    const [ana, leo, mar] = replicas as [Replica, Replica, Replica];
    expect(estado(leo)).toEqual(estado(ana));
    expect(estado(mar)).toEqual(estado(ana));
    expect(leo.documento.huella()).toBe(ana.documento.huella());
    expect(mar.documento.huella()).toBe(ana.documento.huella());
  });

  it('el orden de llegada de dos cambios simultáneos no influye', () => {
    const origen = new Replica('ana');
    const nota = origen.crearNota([0, 0], 'hola', 'cobre');
    const base = origen.faltantes({});
    const [ana, leo] = [new Replica('ana2'), new Replica('leo')];
    ana.recibir(base);
    leo.recibir(base);
    const deAna = ana.poner(nota, 'posicion', [10, 10])!;
    const deLeo = leo.poner(nota, 'posicion', [90, 90])!;
    expect(deAna.reloj).toBe(deLeo.reloj);

    const [uno, otro] = [new Replica('x'), new Replica('y')];
    uno.recibir([...base, deAna]);
    uno.recibir([deLeo]);
    otro.recibir([...base, deLeo]);
    otro.recibir([deAna]);
    expect(uno.documento.huella()).toBe(otro.documento.huella());
    expect(uno.documento.objetos.get(nota)!.registros.posicion.valor).toEqual([90, 90]);
  });

  it('recibir dos veces lo mismo no cambia nada', () => {
    const [ana] = sesionAlAzar(3);
    const copia = new Replica('copia');
    const ops = ana!.faltantes({});
    expect(copia.recibir(ops)).toHaveLength(ops.length);
    const huella = copia.documento.huella();
    expect(copia.recibir(ops)).toEqual([]);
    expect(copia.documento.huella()).toBe(huella);
  });

  it('guarda lo que llega antes de tiempo hasta que llega lo anterior', () => {
    const ana = new Replica('ana');
    const trazo = ana.crearTrazo('cobre');
    ana.alargarTrazo(trazo, [1, 1, 5]);
    ana.alargarTrazo(trazo, [2, 2, 5]);
    const [crear, primero, segundo] = ana.faltantes({}) as [Operacion, Operacion, Operacion];
    const leo = new Replica('leo');
    expect(leo.recibir([segundo])).toEqual([]);
    expect(leo.recibir([primero])).toEqual([]);
    expect(leo.esperando).toBe(2);
    expect(leo.recibir([crear])).toEqual([crear, primero, segundo]);
    expect(leo.documento.objetos.get(trazo)!.puntos).toEqual([1, 1, 5, 2, 2, 5]);
  });

  it('un cambio espera a la creación de su objeto aunque sea de otra réplica', () => {
    const [ana, leo, mar] = [new Replica('ana'), new Replica('leo'), new Replica('mar')];
    const nota = ana.crearNota([0, 0], '', 'cobre');
    sincronizar(ana, leo);
    const mover = leo.poner(nota, 'posicion', [5, 5])!;
    expect(mar.recibir([mover])).toEqual([]);
    expect(mar.recibir(ana.faltantes({}))).toHaveLength(2);
    expect(mar.documento.huella()).toBe(leo.documento.huella());
  });
});

describe('conflictos', () => {
  const pareja = () => {
    const [ana, leo] = [new Replica('ana'), new Replica('leo')];
    const nota = ana.crearNota([0, 0], 'hola', 'cobre');
    sincronizar(ana, leo);
    return { ana, leo, nota, ver: (r: Replica) => r.documento.objetos.get(nota)! };
  };

  it('cambios simultáneos en propiedades distintas se conservan los dos', () => {
    const { ana, leo, nota, ver } = pareja();
    ana.poner(nota, 'color', 'hueso');
    leo.poner(nota, 'posicion', [40, 50]);
    sincronizar(ana, leo);
    for (const r of [ana, leo]) {
      expect(ver(r).registros.color.valor).toBe('hueso');
      expect(ver(r).registros.posicion.valor).toEqual([40, 50]);
    }
  });

  it('borrar gana a editar, y al recuperar la nota aparece la edición', () => {
    const { ana, leo, nota, ver } = pareja();
    ana.borrar([nota]);
    leo.poner(nota, 'texto', 'editada sin red');
    leo.poner(nota, 'texto', 'editada dos veces');
    sincronizar(ana, leo);
    expect(leo.documento.visibles()).toEqual([]);
    ana.deshacer();
    sincronizar(ana, leo);
    expect(leo.documento.visibles()).toHaveLength(1);
    expect(ver(ana).registros.texto.valor).toBe('editada dos veces');
  });

  it('si los dos borran, deshacer uno no anula el borrado del otro', () => {
    const { ana, leo, nota } = pareja();
    ana.borrar([nota]);
    leo.borrar([nota]);
    sincronizar(ana, leo);
    ana.deshacer();
    sincronizar(ana, leo);
    expect(ana.documento.visibles()).toEqual([]);
    leo.deshacer();
    sincronizar(ana, leo);
    expect(ana.documento.visibles()).toHaveLength(1);
  });

  it('apilar a la vez deja el mismo orden en los dos lados', () => {
    const { ana, leo, nota } = pareja();
    const otra = leo.crearNota([9, 9], '', 'petroleo');
    sincronizar(ana, leo);
    ana.traerAlFrente(nota);
    leo.traerAlFrente(nota);
    leo.traerAlFrente(otra);
    sincronizar(ana, leo);
    const orden = (r: Replica) => r.documento.visibles().map((o) => o.id);
    expect(orden(ana)).toEqual(orden(leo));
    expect(orden(ana).at(-1)).toBe(otra);
  });

  it('nadie puede alargar el trazo de otro', () => {
    const { ana, leo } = pareja();
    const trazo = ana.crearTrazo('cobre');
    sincronizar(ana, leo);
    leo.alargarTrazo(trazo, [1, 1, 1]);
    sincronizar(ana, leo);
    expect(ana.documento.objetos.get(trazo)!.puntos).toEqual([]);
    expect(ana.documento.huella()).toBe(leo.documento.huella());
  });
});

describe('deshacer', () => {
  it('recorre hacia atrás los cambios propios', () => {
    const ana = new Replica('ana');
    const nota = ana.crearNota([0, 0], 'a', 'cobre');
    ana.poner(nota, 'posicion', [1, 1]);
    ana.poner(nota, 'posicion', [2, 2]);
    const posicion = () => ana.documento.objetos.get(nota)!.registros.posicion.valor;
    ana.deshacer();
    expect(posicion()).toEqual([1, 1]);
    ana.deshacer();
    expect(posicion()).toEqual([0, 0]);
    ana.deshacer();
    expect(ana.documento.visibles()).toEqual([]);
    expect(ana.deshacer()).toEqual([]);
    expect(ana.puedeDeshacer).toBe(false);
  });

  it('se salta lo que otra persona ha cambiado después', () => {
    const [ana, leo] = [new Replica('ana'), new Replica('leo')];
    const nota = ana.crearNota([0, 0], '', 'cobre');
    ana.poner(nota, 'color', 'hueso');
    ana.poner(nota, 'posicion', [1, 1]);
    sincronizar(ana, leo);
    leo.poner(nota, 'posicion', [7, 7]);
    sincronizar(ana, leo);
    ana.deshacer();
    const { posicion, color } = ana.documento.objetos.get(nota)!.registros;
    expect(posicion.valor).toEqual([7, 7]);
    expect(color.valor).toBe('cobre');
  });

  it('tampoco pisa lo ajeno que quedó entre dos cambios propios', () => {
    const [ana, leo] = [new Replica('ana'), new Replica('leo')];
    const nota = ana.crearNota([0, 0], '', 'cobre');
    ana.poner(nota, 'posicion', [1, 1]);
    sincronizar(ana, leo);
    leo.poner(nota, 'posicion', [7, 7]);
    sincronizar(ana, leo);
    ana.poner(nota, 'posicion', [2, 2]);
    ana.deshacer();
    ana.deshacer();
    ana.deshacer();
    const objeto = ana.documento.objetos.get(nota)!;
    expect(objeto.registros.posicion.valor).toEqual([7, 7]);
    expect(objeto.lapidas.size).toBe(0);
  });

  it('con cambios al azar, nunca altera un valor escrito por otro ni oculta un objeto ajeno', () => {
    for (let semilla = 1; semilla <= 40; semilla++) {
      const ana = sesionAlAzar(semilla)[0]!;
      const ajenos = () => [...ana.documento.objetos.values()].flatMap((o) => [
        ...Object.entries(o.registros).filter(([, r]) => r.sello.replica !== 'ana').map(([p, r]) => [o.id, p, r]),
        ...[...o.lapidas].filter((r) => r !== 'ana').map((r) => [o.id, 'lápida', r]),
      ]);
      const visiblesAjenos = () => ana.documento.visibles().filter((o) => o.autor !== 'ana').map((o) => o.id);
      const [antes, visibles] = [ajenos(), visiblesAjenos()];
      while (ana.puedeDeshacer) ana.deshacer();
      expect(ajenos()).toEqual(antes);
      expect(visiblesAjenos()).toEqual(expect.arrayContaining(visibles));
    }
  });

  it('un borrado de varios objetos se recupera de una vez', () => {
    const ana = new Replica('ana');
    const ids = [1, 2, 3].map((n) => ana.crearNota([n, n], '', 'cobre'));
    ana.borrar(ids);
    expect(ana.documento.visibles()).toEqual([]);
    ana.deshacer();
    expect(ana.documento.visibles()).toHaveLength(3);
  });
});

describe('sincronización por diferencias', () => {
  it('envía exactamente lo que falta', () => {
    const [ana, leo] = [new Replica('ana'), new Replica('leo')];
    ana.crearNota([0, 0], 'uno', 'cobre');
    ana.crearNota([0, 0], 'dos', 'cobre');
    sincronizar(ana, leo);
    expect(ana.faltantes(leo.version)).toEqual([]);
    ana.crearNota([0, 0], 'tres', 'cobre');
    leo.crearNota([0, 0], 'cuatro', 'petroleo');
    expect(ana.faltantes(leo.version).map((op) => `${op.replica}:${op.sec}`)).toEqual(['ana:3']);
    expect(leo.faltantes(ana.version).map((op) => `${op.replica}:${op.sec}`)).toEqual(['leo:1']);
  });

  it('una réplica puede pasar a otra lo que aprendió de una tercera', () => {
    const [ana, leo, mar] = [new Replica('ana'), new Replica('leo'), new Replica('mar')];
    ana.crearNota([0, 0], '', 'cobre');
    sincronizar(ana, leo);
    sincronizar(leo, mar);
    expect(mar.documento.huella()).toBe(ana.documento.huella());
  });
});

describe('serialización', () => {
  it('guardar y cargar reconstruye el mismo estado', () => {
    const ana = sesionAlAzar(11)[0]!;
    const cargada = new Replica('ana-recargada');
    cargada.recibir(desdeTexto(aTexto(ana.faltantes({}))));
    expect(cargada.documento.huella()).toBe(ana.documento.huella());
    expect(cargada.version).toEqual(ana.version);
    const op = cargada.poner(cargada.crearNota([1, 1], '', 'cobre'), 'posicion', [3, 3])!;
    expect(op.reloj).toBeGreaterThan(Math.max(...ana.faltantes({}).map((o) => o.reloj)));
  });

  it('descarta lo que no entiende', () => {
    const ana = new Replica('ana');
    ana.crearNota([0, 0], '', 'cobre');
    const buena = ana.faltantes({})[0]!;
    const malas = [
      null, 7, {}, { ...buena, sec: 0 }, { ...buena, props: { color: 'verde' } },
      { replica: 'x', sec: 1, reloj: 1, tipo: 'poner', objeto: 'ana:1', prop: 'toString', valor: 1 },
      { replica: 'x', sec: 1, reloj: 1, tipo: 'puntos', objeto: 'ana:1', puntos: [1, 2] },
    ];
    expect(desdeTexto(JSON.stringify([...malas, buena]))).toEqual([buena]);
    expect(desdeTexto('{roto')).toEqual([]);
  });
});
