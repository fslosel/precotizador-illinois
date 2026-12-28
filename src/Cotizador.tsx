import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase, PAISES_COMP, type Cliente, type Linea, type PaisComp } from './supabase'
import { fmtFecha, fmtPct, fmtUSD, parsearPegado, recalcular } from './calc'

const LOTE = 400 // códigos por consulta
type Filtro = 'todos' | 'inexistentes' | 'sincosto' | 'sinventas' | 'repetidos'
const NIVEL: Record<string, string> = { cliente: 'Cliente', pais: 'País', general: 'General', 'sin ventas': 'Sin ventas' }

export default function Cotizador() {
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [pct, setPct] = useState(0.04)
  const [cuentaTxt, setCuentaTxt] = useState('')
  const [texto, setTexto] = useState('')
  const [lineas, setLineas] = useState<Linea[]>([])
  const [cuentaCotizada, setCuentaCotizada] = useState<Cliente | null>(null)
  const [trabajando, setTrabajando] = useState('')
  const [error, setError] = useState('')
  const [errorCarga, setErrorCarga] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const fileRef = useRef<HTMLInputElement>(null)
  const [mapaPaises, setMapaPaises] = useState<Record<string, PaisComp>>({})

  useEffect(() => {
    supabase.from('clientes').select('cod_cliente,nombre,pais').neq('cod_cliente', '0').order('nombre')
      .then(({ data, error }) => { if (error) setErrorCarga('No se pudo cargar la lista de clientes: ' + error.message); else setClientes(data ?? []) })
    supabase.from('paises_competencia').select('pais_cliente,columna').then(({ data }) => {
      const m: Record<string, PaisComp> = {}
      for (const r of data ?? []) m[String(r.pais_cliente).toLowerCase()] = r.columna as PaisComp
      setMapaPaises(m)
    })
    supabase.from('parametros').select('valor').eq('clave', 'pct_gasto_variable').single()
      .then(({ data }) => { if (data) setPct(Number(data.valor)) })
  }, [])

  const cliente = useMemo(() => {
    const cod = cuentaTxt.split('—')[0].trim()
    return clientes.find((c) => c.cod_cliente === cod) ?? null
  }, [cuentaTxt, clientes])

  const items = useMemo(() => parsearPegado(texto), [texto])

  async function cotizar() {
    setError('')
    if (!cliente) { setError('Elegí una cuenta de la lista.'); return }
    if (!items.length) { setError('Ingresá al menos un código.'); return }
    const out: Linea[] = []
    try {
      for (let i = 0; i < items.length; i += LOTE) {
        setTrabajando(`Procesando ${Math.min(i + LOTE, items.length)} de ${items.length}…`)
        const lote = items.slice(i, i + LOTE)
        const { data, error } = await supabase.rpc('cotizar', { p_cuenta: cliente.cod_cliente, p_codigos: lote.map((x) => x.codigo) })
        if (error) throw error
        for (const l of data as Linea[]) {
          const src = lote[l.orden - 1]
          out.push({ ...l, orden: i + l.orden, cantidad: src?.cantidad ?? null, fob_rev: null })
        }
      }
      // repetidos entre lotes
      const cuenta = new Map<string, number>()
      out.forEach((l) => cuenta.set(l.codigo.toLowerCase(), (cuenta.get(l.codigo.toLowerCase()) ?? 0) + 1))
      out.forEach((l) => { l.repetido = (cuenta.get(l.codigo.toLowerCase()) ?? 0) > 1 })
      setLineas(out)
      setCuentaCotizada(cliente)
      setFiltro('todos')
    } catch (e: any) {
      setError(e.message ?? String(e))
    } finally { setTrabajando('') }
  }

  async function subirExcel(f: File | undefined) {
    if (!f) return
    setError('')
    try {
      const { leerExcelCodigos } = await import('./excel')
      const filas = await leerExcelCodigos(f)
      if (!filas.length) { setError('No encontré códigos en el archivo.'); return }
      setTexto(filas.map((x) => (x.cantidad != null ? `${x.codigo}\t${x.cantidad}` : x.codigo)).join('\n'))
    } catch (e: any) { setError('No pude leer el archivo: ' + (e.message ?? e)) }
    if (fileRef.current) fileRef.current.value = ''
  }

  function setFobRev(orden: number, v: string) {
    const n = v.trim() === '' ? null : Number(v.replace(',', '.'))
    setLineas((ls) => ls.map((l) => (l.orden === orden ? { ...l, fob_rev: n != null && Number.isFinite(n) ? n : null } : l)))
  }

  const cuenta = {
    inexistentes: lineas.filter((l) => !l.existe).length,
    sincosto: lineas.filter((l) => l.existe && l.costo_total == null).length,
    sinventas: lineas.filter((l) => l.existe && l.nivel === 'sin ventas').length,
    repetidos: lineas.filter((l) => l.repetido).length,
  }
  const visibles = lineas.filter((l) =>
    filtro === 'todos' ? true :
    filtro === 'inexistentes' ? !l.existe :
    filtro === 'sincosto' ? l.existe && l.costo_total == null :
    filtro === 'sinventas' ? l.existe && l.nivel === 'sin ventas' : l.repetido)
  const colCliente = cuentaCotizada ? mapaPaises[(cuentaCotizada.pais ?? '').toLowerCase()] : undefined
  const totalFob = lineas.reduce((s, l) => s + (recalcular(l, pct).total ?? 0), 0)

  return (
    <main className="contenido">
      <section className="panel">
        <div className="campo">
          <label>Cuenta</label>
          <input list="lista-clientes" value={cuentaTxt} onChange={(e) => setCuentaTxt(e.target.value)}
            placeholder="Buscá por código o nombre…" className="input-cuenta" />
          <datalist id="lista-clientes">
            {clientes.map((c) => <option key={c.cod_cliente} value={`${c.cod_cliente} — ${c.nombre ?? ''} (${c.pais ?? ''})`} />)}
          </datalist>
          {cliente && <div className="detalle-cuenta"><b>{cliente.nombre}</b> · {cliente.pais}</div>}
          {!cliente && cuentaTxt.trim() && clientes.length > 0 && <div className="sub">Código no encontrado: elegí de la lista.</div>}
          {errorCarga && <p className="err">{errorCarga}</p>}
        </div>
        <div className="campo grow">
          <label>Códigos <span className="sub">(uno por línea · pegá desde Excel · 2ª columna opcional = cantidad)</span></label>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={6}
            placeholder={'4319155\n4326155\t10\n…'} spellCheck={false} />
          <div className="acciones">
            <span className="sub">{items.length} código{items.length === 1 ? '' : 's'}</span>
            <input ref={fileRef} type="file" accept=".xlsx" hidden onChange={(e) => subirExcel(e.target.files?.[0])} />
            <button className="btn-sec" onClick={() => fileRef.current?.click()}>Subir Excel</button>
            <button className="btn-sec" onClick={() => setTexto('')} disabled={!texto}>Limpiar</button>
            <button className="btn" onClick={cotizar} disabled={!!trabajando}>{trabajando || 'Cotizar'}</button>
          </div>
          {error && <p className="err">{error}</p>}
        </div>
      </section>

      {lineas.length > 0 && cuentaCotizada && (
        <section className="resultados">
          <div className="resumen">
            <div className="titulo-res">
              Cuenta <b>{cuentaCotizada.cod_cliente}</b> — {cuentaCotizada.nombre} · {cuentaCotizada.pais}
              {cliente && cliente.cod_cliente !== cuentaCotizada.cod_cliente && <span className="aviso"> · Cambiaste la cuenta: volvé a cotizar</span>}
            </div>
            <div className="chips">
              <Chip activo={filtro === 'todos'} onClick={() => setFiltro('todos')}>Todos {lineas.length}</Chip>
              <Chip tipo="rojo" activo={filtro === 'inexistentes'} n={cuenta.inexistentes} onClick={() => setFiltro('inexistentes')}>Inexistentes</Chip>
              <Chip tipo="naranja" activo={filtro === 'sincosto'} n={cuenta.sincosto} onClick={() => setFiltro('sincosto')}>Sin costo</Chip>
              <Chip tipo="gris" activo={filtro === 'sinventas'} n={cuenta.sinventas} onClick={() => setFiltro('sinventas')}>Sin ventas</Chip>
              <Chip tipo="amarillo" activo={filtro === 'repetidos'} n={cuenta.repetidos} onClick={() => setFiltro('repetidos')}>Repetidos</Chip>
              {totalFob > 0 && <span className="total">Total FOB: U$S {fmtUSD(totalFob)}</span>}
              <button className="btn" onClick={async () => { const { exportarExcel } = await import('./excel'); await exportarExcel(lineas, pct, cuentaCotizada.cod_cliente, cuentaCotizada.nombre ?? '', cuentaCotizada.pais ?? '', colCliente) }}>Exportar a Excel</button>
            </div>
          </div>
          <div className="tabla-wrap">
            <table>
              <thead>
                <tr className="grupos">
                  <th colSpan={6}>Producto</th>
                  <th colSpan={4}>Costos (U$S)</th>
                  <th colSpan={6} className="g-precio">Precio (U$S)</th>
                  <th colSpan={4}>Último precio facturado</th>
                  <th colSpan={5 + PAISES_COMP.length}>Competencia Taranto (U$S)</th>
                </tr>
                <tr>
                  <th>#</th><th>Cant.</th><th>Código</th><th>Cód. público</th><th>Marca</th><th className="desc">Descripción</th>
                  <th>C. Primo</th><th>C. Ind.</th><th>C. Var.</th><th>Costo total</th>
                  <th>FOB hist.</th><th>FOB revisado</th><th>% Margen</th><th>Markup</th><th>Total</th><th>Var. Taranto</th>
                  <th>Nivel</th><th>Fecha</th><th>Cliente</th><th>País</th>
                  <th>Código</th><th>Costo</th><th>General</th>
                  {PAISES_COMP.map(([k, t]) => <th key={k} className={k === colCliente ? 'th-pais' : ''}>{t}</th>)}
                  <th>FOB ref.</th><th>Markup</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((l) => {
                  const c = recalcular(l, pct)
                  const cls = [l.repetido && 'repetido', !l.existe && 'inexistente'].filter(Boolean).join(' ')
                  return (
                    <tr key={l.orden} className={cls}>
                      <td className="n">{l.orden}</td>
                      <td className="n">{l.cantidad ?? ''}</td>
                      <td className="cod">{l.codigo}{l.repetido && <span className="badge amarillo" title="Código repetido">R</span>}</td>
                      <td>{l.existe ? l.cod_publico : <span className="badge rojo">No existe</span>}</td>
                      <td>{l.marca}</td>
                      <td className="desc" title={l.descripcion ?? ''}>{l.descripcion}</td>
                      <td className="n">{fmtUSD(l.c_primo, 4)}</td>
                      <td className="n">{fmtUSD(l.c_ind, 4)}</td>
                      <td className="n">{fmtUSD(l.c_var, 4)}</td>
                      <td className="n">{l.existe && c.costoTotal == null ? <span className="badge naranja">Sin costo</span> : fmtUSD(c.costoTotal, 4)}</td>
                      <td className="n">{l.fob ? fmtUSD(l.fob) : ''}</td>
                      <td className="n"><input className="fob-rev" inputMode="decimal" defaultValue={l.fob_rev ?? ''}
                        placeholder={l.fob ? fmtUSD(l.fob) : '—'} onBlur={(e) => setFobRev(l.orden, e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /></td>
                      <td className={'n ' + (c.margen < 0 ? 'neg' : '')}>{c.fob ? fmtPct(c.margen) : ''}</td>
                      <td className="n">{c.fob && c.costoTotal ? fmtPct(c.markup) : ''}</td>
                      <td className="n">{fmtUSD(c.total)}</td>
                      <td className={'n ' + (c.variacion < 0 ? 'neg' : '')}>{c.variacion ? fmtPct(c.variacion) : ''}</td>
                      <td><span className={'nivel ' + l.nivel.replace(' ', '-')}>{NIVEL[l.nivel]}</span></td>
                      <td>{fmtFecha(l.fecha)}</td>
                      <td className="cli" title={l.cliente_hist ?? ''}>{l.cliente_hist}</td>
                      <td>{l.pais_hist}</td>
                      <td>{l.cod_taranto}</td>
                      <td className="n">{l.comp_costo ? fmtUSD(l.comp_costo, 4) : ''}</td>
                      <td className="n">{l.comp_general ? fmtUSD(l.comp_general) : '-'}</td>
                      {PAISES_COMP.map(([k]) => {
                        const v = l[`comp_${k}` as keyof Linea] as number
                        return <td key={k} className={'n' + (k === colCliente && v ? ' pais-cliente' : '')}>{v ? fmtUSD(v) : '-'}</td>
                      })}
                      <td className="n">{l.comp_fob ? fmtUSD(l.comp_fob) : ''}</td>
                      <td className="n">{l.comp_markup ? fmtUSD(l.comp_markup) : ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="nota">Costo total = Costo primo + Indirectos + {(pct * 100).toFixed(1)}% del FOB. FOB ref. Taranto = precio del país del cliente (en verde) o, si no hay, el general. El FOB histórico es el último precio
            facturado (Factura E) a la cuenta; si no hay, en el país; si no, a cualquier cliente. Cargá un FOB revisado para recalcular margen y markup.</p>
        </section>
      )}
    </main>
  )
}

function Chip(p: { children: React.ReactNode; n?: number; activo: boolean; tipo?: string; onClick: () => void }) {
  if (p.n === 0) return null
  return (
    <button className={`chip ${p.tipo ?? ''} ${p.activo ? 'activo' : ''}`} onClick={p.onClick}>
      {p.children}{p.n != null && <b> {p.n}</b>}
    </button>
  )
}
