import { Opciones, Progreso } from './optimizar';
import { Cuadrante, Problema } from './tipos';

/** Contrato entre la interfaz y el Web Worker. */
export type Orden =
  | {
      readonly tipo: 'cuadrar';
      readonly problema: Problema;
      readonly partida: Cuadrante;
      readonly opciones: Opciones;
    }
  | { readonly tipo: 'detener' };

export type Aviso =
  | { readonly tipo: 'progreso'; readonly progreso: Progreso }
  | { readonly tipo: 'fin'; readonly progreso: Progreso; readonly detenido: boolean };
