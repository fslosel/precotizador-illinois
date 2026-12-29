import type { Linea } from './supabase'

/** Mismas fórmulas que la función cotizar() de la base, aplicadas al FOB revisado. */
export function recalcular(l: Linea, pct: number) {
  // prioridad: FOB revisado > FOB U$S modificado > último precio facturado
  const fob = l.fob_rev ?? l.fob_mod ?? l.fob ?? 0
  const tieneCosto = l.c_primo != null || l.c_ind != null
  const costoTotal = tieneCosto ? (l.c_primo ?? 0) + (l.c_ind ?? 0) + fob * pct : null
  const margen = costoTotal == null || fob === 0 ? 0 : (fob - costoTotal) / fob
  const markup = costoTotal == null || costoTotal === 0 ? 0 : fob / costoTotal - 1
  const variacion = !l.comp_costo || !l.comp_fob ? 0 : fob / l.comp_fob - 1
  const total = l.cantidad != null ? l.cantidad * fob : null
  return { fob, costoTotal, margen, markup, variacion, total }
}

/** Normaliza un código pegado desde Excel: quita espacios y el ".0" de números. */
export function normalizarCodigo(v: unknown): string {
  let s = String(v ?? '').trim()
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '')
  return s
}

/** Interpreta texto pegado: una línea por código; si hay 2ª columna numérica, es la cantidad. */
export function parsearPegado(texto: string): { codigo: string; cantidad: number | null }[] {
  const out: { codigo: string; cantidad: number | null }[] = []
  for (const linea of texto.split(/\r?\n/)) {
    const celdas = linea.split(/\t|;/).map((c) => c.trim())
    const codigo = normalizarCodigo(celdas[0])
    if (!codigo || /^c[oó]d/i.test(codigo)) continue // salta encabezados
    const n = celdas[1] ? Number(celdas[1].replace(',', '.')) : NaN
    out.push({ codigo, cantidad: Number.isFinite(n) ? n : null })
  }
  return out
}

export const fmtUSD = (v: number | null | undefined, d = 2) =>
  v == null ? '' : v.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d })
export const fmtPct = (v: number | null | undefined) =>
  v == null ? '' : (v * 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'
export const fmtFecha = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '')
export const fmtFechaHora = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Convierte lo que escribe el usuario ("1.234,50", "2.15", "2,15") en número; vacío = null. */
export function parsearImporte(v: string): number | null {
  let t = v.trim()
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  const n = t === '' ? null : Number(t)
  return n != null && Number.isFinite(n) ? n : null
}
