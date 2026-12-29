import { createClient } from '@supabase/supabase-js'

// Se configuran como secretos del repositorio (VITE_SUPABASE_URL / VITE_SUPABASE_KEY) o en .env.local.
// La clave es la "publicable" de Supabase; los datos están protegidos por login + políticas RLS.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY as string

// Ingreso con enlace atado al navegador (PKCE): el enlace pedido desde la pantalla de acceso solo funciona
// en el navegador que lo pidió, así que reenviarlo no da acceso. La única excepción es el enlace de la
// invitación inicial (lo genera el administrador): se acepta solo cuando la página se abre desde ese enlace.
// Si la página se abrió desde un enlace de acceso (?code=… o #error=…), lo recordamos para avisar si el ingreso falla
export const veniaDeEnlace = typeof window !== 'undefined' &&
  (new URLSearchParams(window.location.search).has('code') || /error_description|error=/.test(window.location.hash + window.location.search))
const esEnlaceDeInvitacion = typeof window !== 'undefined' && /(^|[#&])access_token=/.test(window.location.hash)

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { flowType: esEnlaceDeInvitacion ? 'implicit' : 'pkce', persistSession: true, detectSessionInUrl: true },
})

export type Cliente = { cod_cliente: string; nombre: string | null; pais: string | null }

export type Linea = {
  orden: number
  codigo: string
  repetido: boolean
  existe: boolean
  cod_publico: string | null
  marca: string | null
  descripcion: string | null
  costo_ant: number | null
  c_primo: number | null
  c_ind: number | null
  c_var: number | null
  costo_total: number | null
  fob: number
  margen: number
  markup: number
  nivel: 'cliente' | 'pais' | 'general' | 'sin ventas'
  fecha: string | null
  cliente_hist: string | null
  pais_hist: string | null
  cod_taranto: string | null
  comp_costo: number
  comp_general: number
  comp_fob: number
  comp_markup: number
  variacion: number
  comp_chile: number
  comp_peru: number
  comp_paraguay: number
  comp_uruguay: number
  comp_colombia: number
  comp_usa: number
  comp_ca: number
  comp_venezuela: number
  comp_aproximada?: boolean
  // agregados en el navegador
  cantidad?: number | null
  fob_rev?: number | null   // FOB revisado (verde): prevalece sobre todo
  fob_mod?: number | null   // FOB U$S modificado a mano (naranja)
  target?: boolean          // FOB U$S marcado como target del cliente (violeta), para revisar
  tar_mod?: boolean         // código Taranto cambiado a mano en esta cotización (naranja)
  tar_sin_penta?: boolean   // el código Taranto cargado a mano no está en la lista Penta
  tar_orig?: Partial<Linea> // valores Taranto originales, para poder volver atrás
}

/** Columnas de precio Taranto por país, en el orden de la lista Penta. */
export const PAISES_COMP = [
  ['chile', 'Chile'], ['peru', 'Perú'], ['paraguay', 'Paraguay'], ['uruguay', 'Uruguay'],
  ['colombia', 'Colombia'], ['usa', 'USA'], ['ca', 'Centroam.'], ['venezuela', 'Venezuela'],
] as const
export type PaisComp = (typeof PAISES_COMP)[number][0]
