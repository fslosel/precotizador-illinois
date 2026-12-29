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
  if (tabla === 'equivalencias_taranto') {
    const m = leerMaster(wb)
    if (m) return m
  }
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

/** Quita el sufijo -C / -F de los códigos Taranto numéricos: "200000-F" -> "200000". */
export const limpiarCodTaranto = (c: string | null) => (c && /^\d+-[CF]$/i.test(c.trim()) ? c.trim().replace(/-[CF]$/i, '') : c)

/**
 * Archivo MASTER de equivalencias (solapa "CARGA DATOS"): encabezado de competidor en una fila y "Código ARG" debajo.
 * Regla aprobada: códigos que empiezan con "TC" -> primera columna con dato entre D y L;
 * resto -> primera columna con dato cuyo encabezado diga TARANTO.
 * TC…MG -> solo códigos Taranto terminados en 08 (si no hay, queda sin equivalencia). "+CERCANO" = equivalencia aproximada.
 */
function leerMaster(wb: ExcelJS.Workbook): { filas: Record<string, any>[]; hoja: string } | null {
  const hojas = [...wb.worksheets].sort((a, b) => (norm(b.name) === 'CARGA DATOS' ? 1 : 0) - (norm(a.name) === 'CARGA DATOS' ? 1 : 0))
  for (const ws of hojas) {
    for (let r = 2; r <= Math.min(ws.rowCount, 30); r++) {
      if (norm(ws.getRow(r).getCell(2).value) !== 'CODIGO ARG') continue
      const enc = ws.getRow(r - 1)
      const colsTaranto: { col: number; titulo: string }[] = []
      for (let c = 1; c <= Math.max(enc.cellCount, 80); c++) {
        const t = norm(enc.getCell(c).value)
        if (t.includes('TARANTO')) colsTaranto.push({ col: c, titulo: t })
      }
      if (!colsTaranto.length) continue
      const colsTC = colsTaranto.filter((x) => x.col >= 4 && x.col <= 12) // D..L
      const letra = (n: number) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) } return s }
      const filas: Record<string, any>[] = []
      for (let i = r + 1; i <= ws.rowCount; i++) {
        const row = ws.getRow(i)
        const cod = convertir(row.getCell(2).value, 'cod')
        if (!cod) continue
        const esTC = cod.toUpperCase().startsWith('TC')
        const esMG = esTC && cod.toUpperCase().endsWith('MG') // regla: TC…MG se compara solo con Taranto terminados en 08
        const orden = esTC ? colsTC : colsTaranto
        let elegido: { col: number; titulo: string } | null = null, tar: string | null = null
        for (const x of orden) {
          const v = limpiarCodTaranto(convertir(row.getCell(x.col).value, 'nz'))
          if (!v) continue
          if (esMG && !v.split('-')[0].trim().endsWith('08')) continue
          elegido = x; tar = v; break
        }
        filas.push({ cod_illinois: cod, cod_taranto: tar, aproximada: !!elegido && elegido.titulo.includes('CERCANO'),
          columna_origen: elegido ? `${letra(elegido.col)} · ${elegido.titulo}` : null })
      }
      return { filas, hoja: ws.name }
    }
  }
  return null
}
