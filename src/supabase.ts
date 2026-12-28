import { createClient } from '@supabase/supabase-js'

// Se configuran como secretos del repositorio (VITE_SUPABASE_URL / VITE_SUPABASE_KEY) o en .env.local.
// La clave es la "publicable" de Supabase; los datos están protegidos por login + políticas RLS.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY as string

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { flowType: 'implicit', persistSession: true, detectSessionInUrl: true },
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
  // agregados en el navegador
  cantidad?: number | null
  fob_rev?: number | null
}
