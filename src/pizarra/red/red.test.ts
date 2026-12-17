import { describe, expect, it } from 'vitest';
import type { Operacion } from '../crdt/operaciones';
import { Replica } from '../crdt/replica';
import { azarConSemilla } from './azar';
import { descodificar } from './mensajes';
import { EnlacePestanas, type Canal } from './pestanas';
import { RedSimulada, type Condiciones } from './red-simulada';
import { Sincronizador } from './sincronizador';

/** Ana y Leo unidos por una red con esas condiciones y un reloj que avanza a mano. */
function montar(condiciones: Condiciones, semilla = 1) {
  let ahora = 0;
  const red = new RedSimulada(condiciones, azarConSemilla(semilla));
  const opsEnviadas: Operacion[] = [];
  const crear = (id: string, otro: string) => {
    const replica = new Replica(id);
    const enlace = new Sincronizador(replica, (texto) => {
      const mensaje = descodificar(texto);
      if (mensaje?.tipo === 'cambios') opsEnviadas.push(...mensaje.ops);
      red.enviar(id, otro, texto, ahora);
    }, () => ahora, () => 500);
    replica.alCambiar((ops, origen) => { if (origen === 'propio') enlace.difundir(ops); });
    red.conectar(id, (texto) => enlace.recibir(descodificar(texto)!));
    return { replica, enlace };
  };
  const ana = crear('ana', 'leo');
  const leo = crear('leo', 'ana');
  return {
    red, ana, leo, opsEnviadas,
    pasar(ms: number) {
      for (const fin = ahora + ms; ahora < fin; ahora += 10) {
        red.avanzar(ahora);
        if (ahora % 100 === 0) { ana.enlace.latido(); leo.enlace.latido(); }
      }
    },
    cortar() { ana.enlace.conectado = false; red.cortar('ana'); },
    volver() { red.restablecer('ana'); ana.enlace.reanudar(); },
  };
}

const PERFECTA: Condiciones = { latencia: 20, variacion: 0, perdida: 0, duplicados: 0 };

describe('sincronizador', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('converge con pérdida, duplicados, desorden y cortes (semilla %i)', (semilla) => {
    const m = montar({ latencia: 50, variacion: 400, perdida: 0.4, duplicados: 0.3 }, semilla);
    const azar = azarConSemilla(semilla + 100);
    for (let i = 0; i < 60; i++) {
      const { replica } = azar() < 0.5 ? m.ana : m.leo;
      const nota = replica.documento.visibles()[0]?.id;
      if (nota && azar() < 0.5) replica.poner(nota, 'posicion', [i, i]);
      else replica.crearNota([i, 0], `${i}`, 'cobre');
      if (i === 15) m.cortar();
      if (i === 40) m.volver();
      m.pasar(60);
    }
    m.pasar(60_000);
    expect(m.leo.replica.documento.objetos.size).toBeGreaterThan(10);
    expect(m.ana.replica.documento.huella()).toBe(m.leo.replica.documento.huella());
  });

  it('tras un corte solo viaja lo que falta, y una sola vez', () => {
    const m = montar(PERFECTA);
    m.ana.replica.crearNota([0, 0], 'antes', 'cobre');
    m.pasar(2000);
    m.cortar();
    m.ana.replica.crearNota([0, 0], 'sin red', 'cobre');
    m.ana.replica.crearNota([0, 0], 'sin red', 'cobre');
    m.leo.enlace.conectado = false;
    m.leo.replica.crearNota([0, 0], 'a la vez', 'petroleo');
    m.leo.enlace.conectado = true;
    m.opsEnviadas.length = 0;
    m.volver();
    m.pasar(3000);
    expect(m.opsEnviadas.map((op) => `${op.replica}:${op.sec}`).sort()).toEqual(['ana:2', 'ana:3', 'leo:1']);
    expect(m.ana.replica.documento.huella()).toBe(m.leo.replica.documento.huella());
  });

  it('cuando los dos están al día el canal queda en silencio', () => {
    const m = montar(PERFECTA);
    m.ana.replica.crearNota([0, 0], '', 'cobre');
    m.pasar(3000);
    const enviados = m.red.cuentas.enviados;
    m.pasar(10_000);
    expect(m.red.cuentas.enviados).toBe(enviados);
  });

  it('sin conexión no llega nada', () => {
    const m = montar(PERFECTA);
    m.cortar();
    m.ana.replica.crearNota([0, 0], '', 'cobre');
    m.leo.replica.crearNota([0, 0], '', 'petroleo');
    m.pasar(5000);
    expect(m.ana.replica.documento.objetos.size).toBe(1);
    expect(m.leo.replica.documento.objetos.size).toBe(1);
  });
});

describe('pestañas', () => {
  /** Canal en memoria: como BroadcastChannel, no devuelve a nadie sus propios mensajes. */
  function canales(cuantos: number) {
    const cola: (() => void)[] = [];
    let mensajes = 0;
    const lista: Canal[] = Array.from({ length: cuantos }, () => ({ onmessage: null, postMessage: () => {} }));
    for (const canal of lista) {
      canal.postMessage = (data) => {
        mensajes++;
        for (const otro of lista) if (otro !== canal) cola.push(() => otro.onmessage?.({ data } as MessageEvent));
      };
    }
    return { lista, vaciar() { for (let f = cola.shift(); f; f = cola.shift()) f(); return mensajes; } };
  }

  it('tres pestañas se igualan sin eco ni bucles', () => {
    const { lista, vaciar } = canales(3);
    const pestanas = lista.map((canal, i) => {
      const replica = new Replica(`ana-${i}`);
      // Reenvía lo nuevo a su propio canal, el caso más propenso a hacer bucles.
      const enlace: EnlacePestanas = new EnlacePestanas(replica, canal, (nuevas) => enlace.difundir(nuevas));
      return { replica, enlace };
    });
    pestanas[0]!.replica.crearNota([0, 0], 'de antes', 'cobre');
    pestanas[2]!.replica.crearNota([0, 0], 'de antes', 'cobre');
    for (const { enlace } of pestanas) enlace.saludar();
    vaciar();
    const huellas = new Set(pestanas.map((p) => p.replica.documento.huella()));
    expect(huellas.size).toBe(1);
    expect(pestanas[1]!.replica.documento.objetos.size).toBe(2);

    const antes = vaciar();
    const nota = pestanas[0]!.replica.crearNota([1, 1], 'nueva', 'cobre');
    pestanas[0]!.enlace.difundir(pestanas[0]!.replica.faltantes(pestanas[1]!.replica.version));
    // Uno de origen y un reenvío por cada pestaña que la estrena: ahí se acaba.
    expect(vaciar() - antes).toBe(3);
    expect(pestanas[2]!.replica.documento.objetos.has(nota)).toBe(true);
  });
});
