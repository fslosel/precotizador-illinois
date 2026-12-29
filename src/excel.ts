import ExcelJS from 'exceljs'
import { PAISES_COMP, type Linea, type PaisComp } from './supabase'
import { normalizarCodigo, recalcular } from './calc'

/** Lee un .xlsx: busca una columna cuyo encabezado contenga "cod" (si no, usa la A) y opcionalmente "cant". */
export async function leerExcelCodigos(file: File): Promise<{ codigo: string; cantidad: number | null }[]> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  const ws = wb.worksheets[0]
  if (!ws) return []
  const val = (c: ExcelJS.Cell) => {
    const v = c.value as any
    if (v && typeof v === 'object') return v.result ?? v.text ?? v.richText?.map((r: any) => r.text).join('') ?? ''
    return v ?? ''
  }
  // encabezado: primera fila con algún texto que contenga "cod"
  let headerRow = 0, colCod = 1, colCant = 0
  for (let r = 1; r <= Math.min(ws.rowCount, 30) && !headerRow; r++) {
    ws.getRow(r).eachCell((cell, col) => {
      const t = String(val(cell)).toLowerCase()
      if (!headerRow && /c[oó]d/.test(t)) { headerRow = r; colCod = col }
    })
  }
  if (headerRow) {
    ws.getRow(headerRow).eachCell((cell, col) => {
      if (/cant/.test(String(val(cell)).toLowerCase())) colCant = col
    })
  }
  const out: { codigo: string; cantidad: number | null }[] = []
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const codigo = normalizarCodigo(val(row.getCell(colCod)))
    if (!codigo) continue
    const raw = colCant ? String(val(row.getCell(colCant))).trim().replace(',', '.') : ''
    const n = raw === '' ? NaN : Number(raw)
    out.push({ codigo, cantidad: Number.isFinite(n) ? n : null })
  }
  return out
}

const RED = 'FFC0272D', BLACK = 'FF000000', WHITE = 'FFFFFFFF', GRAY = 'FFD9D9D9'
const AMARILLO = 'FFFFF2CC', ROSA = 'FFFCE4E4', VERDE = 'FFE2F0D9'

export async function exportarExcel(lineas: Linea[], pct: number, cuenta: string, nombre: string, pais: string, colCliente?: PaisComp) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Pre cotización', { views: [{ state: 'frozen', ySplit: 7 }] })
  // [título, ancho, formato]
  type Col = [string, number, string?]
  const cols: Col[] = [
    ['#', 5], ['Cant.', 8], ['Código interno', 13], ['Código público', 16], ['Marca', 14], ['Descripción', 30],
    ['C. Primo', 10, '#,##0.00'], ['C. Ind.', 10, '#,##0.00'], ['C. Var.', 10, '#,##0.00'], ['Costo total', 11, '#,##0.00'],
    ['FOB U$S', 12, '#,##0.00'], ['FOB revisado', 12, '#,##0.00'], ['FOB final', 11, '#,##0.00'],
    ['% Margen', 10, '0.00%'], ['Markup', 10, '0.00%'], ['Total FOB', 12, '#,##0.00'],
    ['Nivel precio', 12], ['Precio venta', 11, '#,##0.00'], ['Fecha', 11, 'dd/mm/yyyy'], ['Cliente (último precio)', 30], ['País', 12],
    ['Cód. Taranto', 13], ['Costo Taranto', 12, '#,##0.00'], ['Taranto General', 11, '#,##0.00'],
    ...PAISES_COMP.map(([, t]) => [`Taranto ${t}`, 11, '#,##0.00'] as Col),
    ['FOB ref. Taranto', 12, '#,##0.00'],
    ['Observaciones', 28],
  ]
  const colPaisCliente = colCliente ? 25 + PAISES_COMP.findIndex(([k]) => k === colCliente) : -1
  const colsPais = new Set(PAISES_COMP.map((_, i) => 25 + i).concat([24]))
  ws.columns = cols.map(([t, w]) => ({ width: w, hidden: ['C. Primo', 'C. Ind.', 'C. Var.'].includes(t) }))
  const nc = cols.length

  try {
    const resp = await fetch(import.meta.env.BASE_URL + 'illinois-logo.png')
    const img = wb.addImage({ buffer: await resp.arrayBuffer(), extension: 'png' })
    ws.addImage(img, { tl: { col: 0, row: 0 }, ext: { width: 150, height: 38 } })
  } catch { /* sin logo */ }
  for (const r of [1, 2, 3]) ws.getRow(r).height = 16

  ws.mergeCells(4, 1, 4, nc)
  const t = ws.getCell(4, 1)
  t.value = 'JUNTAS ILLINOIS S.A. — Pre cotización de exportación'
  t.font = { name: 'Arial', size: 14, bold: true, color: { argb: WHITE } }
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: RED } }
  t.alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getRow(4).height = 22

  ws.mergeCells(5, 1, 5, nc)
  const s = ws.getCell(5, 1)
  const hoy = new Date().toLocaleDateString('es-AR')
  s.value = `Cliente ${cuenta} — ${nombre} — ${pais}   ·   Fecha: ${hoy}   ·   Precios en U$S`
  s.font = { name: 'Arial', size: 10 }
  s.alignment = { horizontal: 'center' }

  const h = ws.getRow(7)
  cols.forEach(([titulo], i) => {
    const c = h.getCell(i + 1)
    c.value = titulo
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: WHITE } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BLACK } }
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    if (titulo === '% Margen') c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E5E20' } }
  })
  h.height = 30

  const border = { style: 'thin' as const, color: { argb: GRAY } }
  let r = 8, totalFob = 0
  for (const l of lineas) {
    const c = recalcular(l, pct)
    const obs = [
      !l.existe && 'Código inexistente',
      l.existe && l.costo_total == null && 'Sin costo',
      l.nivel === 'sin ventas' && l.existe && 'Sin ventas previas',
      l.repetido && 'Código repetido',
      l.target && 'Target del cliente: revisar',
    ].filter(Boolean).join(' · ')
    const fila = ws.getRow(r)
    fila.values = [
      l.orden, l.cantidad ?? null, l.codigo, l.cod_publico, l.marca, l.descripcion,
      l.c_primo, l.c_ind, l.c_var, c.costoTotal,
      (l.fob_mod ?? l.fob) || null, l.fob_rev ?? null, c.fob || null, c.margen, c.markup, c.total,
      l.nivel, l.fob || null, l.fecha ? new Date(Date.UTC(+l.fecha.slice(0, 4), +l.fecha.slice(5, 7) - 1, +l.fecha.slice(8, 10))) : null, l.cliente_hist, l.pais_hist,
      l.cod_taranto, l.comp_costo || null, l.comp_general || '-',
      ...PAISES_COMP.map(([k]) => (l[`comp_${k}` as keyof Linea] as number) || '-'),
      l.comp_fob || null,
      obs || null,
    ]
    if (c.total) totalFob += c.total
    fila.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { name: 'Arial', size: 9, color: { argb: !l.existe ? 'FFC0272D' : 'FF000000' } }
      cell.border = { top: border, left: border, bottom: border, right: border }
      const fmt = cols[col - 1]?.[2]
      if (fmt) cell.numFmt = fmt
      if (colsPais.has(col)) cell.alignment = { horizontal: 'right' }
      if (l.repetido) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMARILLO } }
      else if (!l.existe) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ROSA } }
      if (col === 14) cell.font = { ...cell.font, bold: true }
      if (col === 22 && l.tar_mod) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFB45C' } }
      else if (col === 22 && l.comp_aproximada) cell.font = { ...cell.font, bold: true, color: { argb: 'FFC00000' } }
      if (col === 11 && l.target) { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB4A7D6' } }; cell.font = { ...cell.font, bold: true } }
      else if (col === 11 && l.fob_mod != null) { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFB45C' } }; cell.font = { ...cell.font, bold: true } }
      if (col === 12 && l.fob_rev != null) { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFA9D08E' } }; cell.font = { ...cell.font, bold: true } }
      if (col === colPaisCliente && cell.value !== '-' && cell.value != null) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: VERDE } }
        cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF1A5E20' } }
      }
    })
    r++
  }
  ws.autoFilter = { from: { row: 7, column: 1 }, to: { row: r - 1, column: nc } }
  const tr = ws.getRow(r)
  tr.getCell(15).value = 'TOTAL'
  tr.getCell(16).value = totalFob || null
  for (const col of [15, 16]) {
    const cell = tr.getCell(col)
    cell.font = { name: 'Arial', size: 10, bold: true }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRAY } }
    cell.numFmt = '#,##0.00'
    cell.alignment = { horizontal: 'right' }
  }
  ws.mergeCells(r + 2, 1, r + 2, nc)
  const nota = ws.getCell(r + 2, 1)
  nota.value = `Costo total = Costo primo + Indirectos + ${(pct * 100).toFixed(1)}% del FOB. ` +
    'FOB histórico: último precio facturado (cliente → país → general). Verde: precio Taranto del país del cliente. Naranja: FOB U$S modificado a mano. Violeta: target del cliente a revisar. Código Taranto en rojo: equivalencia aproximada; en naranja: cambiado a mano. Verde (FOB revisado): prevalece para margen, markup y total. Amarillo: código repetido. Rosa: código inexistente.'
  nota.font = { name: 'Arial', size: 9, color: { argb: 'FF666666' } }

  const buf = await wb.xlsx.writeBuffer()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  a.download = `Precotizacion_${cuenta}_${new Date().toISOString().slice(0, 10)}.xlsx`
  a.click()
  URL.revokeObjectURL(a.href)
}
