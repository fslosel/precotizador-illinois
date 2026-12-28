import ExcelJS from 'exceljs'

import { BASES, type Tabla, type Tipo } from './bases'
export { BASES, type Tabla }

const ERRORES = new Set(['#N/A', '#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#NUM!', '#NULL!'])

function crudo(v: any): any {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('error' in v) return null
    if ('result' in v) return crudo(v.result)
    if ('richText' in v) return v.richText.map((r: any) => r.text).join('')
    if ('text' in v) return v.text
    return null
  }
  if (typeof v === 'string' && ERRORES.has(v.trim())) return null
  return v
}

function convertir(v: any, t: Tipo): any {
  v = crudo(v)
  if (v == null || v === '') return null
  switch (t) {
    case 'cod':
    case 'nz': {
      let s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(v)) : v instanceof Date ? '' : String(v).trim()
      if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '')
      if (t === 'nz' && (s === '0' || s === '')) return null
      return s || null
    }
    case 'txt': {
      const s = typeof v === 'number' && Number.isInteger(v) ? String(v) : String(v).trim()
      return s || null
    }
    case 'num': {
      if (typeof v === 'number') return v
      let s = String(v).trim()
      if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
      const n = Number(s)
      return Number.isFinite(n) ? n : null
    }
    case 'fecha': {
      if (v instanceof Date) return v.toISOString().slice(0, 10)
      if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10)
      const m = String(v).trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/)
      if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` }
      const iso = String(v).trim().match(/^\d{4}-\d{2}-\d{2}/)
      return iso ? iso[0] : null
    }
  }
}

const norm = (s: any) => String(crudo(s) ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()

/** Busca la hoja y la fila de encabezado que corresponden a la base; devuelve las filas convertidas. */
export async function leerBase(file: File, tabla: Tabla): Promise<{ filas: Record<string, any>[]; hoja: string }> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  const { config, solapa } = BASES[tabla]
  const hojas = [...wb.worksheets].sort((a, b) => (norm(b.name) === norm(solapa) ? 1 : 0) - (norm(a.name) === norm(solapa) ? 1 : 0))
  for (const ws of hojas) {
    for (let r = 1; r <= Math.min(ws.rowCount, 40); r++) {
      const fila = ws.getRow(r)
      if (config.modo === 'encabezados') {
        const mapa: Record<number, [string, Tipo]> = {}
        const vistos = new Set<string>()
        fila.eachCell((cell, col) => {
          const h = norm(cell.value)
          if (config.campos[h] && !vistos.has(h)) { mapa[col] = config.campos[h]; vistos.add(h) }
        })
        if (!config.requeridos.every((x) => vistos.has(x))) continue
        const filas: Record<string, any>[] = []
        for (let i = r + 1; i <= ws.rowCount; i++) {
          const row = ws.getRow(i)
          const o: Record<string, any> = {}
          let algo = false
          for (const [col, [campo, tipo]] of Object.entries(mapa)) {
            const v = convertir(row.getCell(+col).value, tipo)
            o[campo] = v
            if (v != null) algo = true
          }
          if (algo) filas.push(o)
        }
        return { filas, hoja: ws.name }
      } else {
        if (norm(fila.getCell(config.marca[0]).value) !== config.marca[1]) continue
        const filas: Record<string, any>[] = []
        for (let i = r + 1; i <= ws.rowCount; i++) {
          const row = ws.getRow(i)
          const o: Record<string, any> = {}
          for (const [col, campo, tipo] of config.campos) o[campo] = convertir(row.getCell(col).value, tipo)
          const clave = tabla === 'competencia_taranto' ? o.cod_taranto : o.cod_illinois
          if (clave != null && norm(clave) !== config.marca[1]) filas.push(o)
        }
        return { filas, hoja: ws.name }
      }
    }
  }
  throw new Error(`El archivo no tiene la estructura de la solapa "${solapa}". Revisá que tenga los mismos encabezados que el Excel original.`)
}
