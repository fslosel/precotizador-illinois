import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase, PAISES_COMP, type Cliente, type Linea, type PaisComp } from './supabase'
import { fmtFecha, fmtFechaHora, fmtPct, fmtUSD, parsearImporte, parsearPegado, recalcular } from './calc'

const LOTE = 400 // códigos por consulta
type Filtro = 'todos' | 'inexistentes' | 'sincosto' | 'sinventas' | 'repetidos' | 'target'
const NIVEL: Record<string, string> = { cliente: 'Cliente', pais: 'País', general: 'General', 'sin ventas': 'Sin ventas' }

const CAMPOS_TAR = ['cod_taranto', 'comp_costo', 'comp_general', 'comp_fob', 'comp_markup', 'comp_aproximada', 'comp_chile', 'comp_peru',
  'comp_paraguay', 'comp_uruguay', 'comp_colombia', 'comp_usa', 'comp_ca', 'comp_venezuela'] as const
function camposTaranto(l: Linea): Partial<Linea> {
  const o: any = {}
  for (const k of CAMPOS_TAR) o[k] = (l as any)[k]
  return o
}

export type MetaCot = { id: string; numero: number; version: number; creado: string; creado_por: string | null; modificado: string; modificado_por: string | null }

export default function Cotizador({ abrirId, onAbierta, email }: { abrirId: string | null; onAbierta: () => void; email: string }) {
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
  const [filtroPub, setFiltroPub] = useState('')
  const [menu, setMenu] = useState<{ x: number; y: number; orden: number; tipo: 'fob' | 'tar' } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [mapaPaises, setMapaPaises] = useState<Record<string, PaisComp>>({})
  const [meta, setMeta] = useState<MetaCot | null>(null)
  const [titulo, setTitulo] = useState('')
  const [obs, setObs] = useState('')
  const [dirty, setDirty] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState('')
  const [carga, setCarga] = useState(0) // fuerza refresco de inputs al cargar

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
    if (!cliente) { setError('Elegí un cliente de la lista.'); return }
    if (!items.length) { setError('Ingresá al menos un código.'); return }
    const out: Linea[] = []
    // conserva FOB revisado y cantidad ya cargados si se recalcula la misma cuenta
    const previos = new Map<string, { rev: number | null; mod: number | null; target: boolean; tar: Partial<Linea> | null }[]>()
    if (cuentaCotizada?.cod_cliente === cliente.cod_cliente)
      for (const l of lineas) {
        const k = l.codigo.toLowerCase()
        previos.set(k, [...(previos.get(k) ?? []), { rev: l.fob_rev ?? null, mod: l.fob_mod ?? null, target: !!l.target, tar: l.tar_mod ? camposTaranto(l) : null }])
      }
    try {
      for (let i = 0; i < items.length; i += LOTE) {
        setTrabajando(`Procesando ${Math.min(i + LOTE, items.length)} de ${items.length}…`)
        const lote = items.slice(i, i + LOTE)
        const { data, error } = await supabase.rpc('cotizar', { p_cuenta: cliente.cod_cliente, p_codigos: lote.map((x) => x.codigo) })
        if (error) throw error
        for (const l of data as Linea[]) {
          const src = lote[l.orden - 1]
          const prev = previos.get(l.codigo.toLowerCase())?.shift()
          const base: Linea = { ...l, orden: i + l.orden, cantidad: src?.cantidad ?? null, fob_rev: prev?.rev ?? null, fob_mod: prev?.mod ?? null, target: prev?.target ?? false }
          out.push(prev?.tar ? { ...base, ...prev.tar, tar_mod: true, tar_orig: camposTaranto(l) } : base)
        }
      }
      // repetidos entre lotes
      const cuenta = new Map<string, number>()
      out.forEach((l) => cuenta.set(l.codigo.toLowerCase(), (cuenta.get(l.codigo.toLowerCase()) ?? 0) + 1))
      out.forEach((l) => { l.repetido = (cuenta.get(l.codigo.toLowerCase()) ?? 0) > 1 })
      setLineas(out)
      setCuentaCotizada(cliente)
      setFiltro('todos')
      setDirty(true)
      setCarga((c) => c + 1)
    } catch (e: any) {
      setError(e.message ?? String(e))
    } finally { setTrabajando('') }
  }

  // abrir una cotización guardada
  useEffect(() => {
    if (!abrirId) return
    ;(async () => {
      const { data, error } = await supabase.from('cotizaciones').select('*').eq('id', abrirId).single()
      onAbierta()
      if (error || !data) { setError('No pude abrir la cotización: ' + (error?.message ?? '')); return }
      cargarGuardada(data)
    })()
  }, [abrirId])

  function cargarGuardada(data: any) {
    const ls = (data.items ?? []) as Linea[]
    setLineas(ls)
    setCuentaCotizada({ cod_cliente: data.cod_cliente, nombre: data.nombre_cliente, pais: data.pais })
    setCuentaTxt(`${data.cod_cliente} — ${data.nombre_cliente ?? ''} (${data.pais ?? ''})`)
    setTexto(ls.map((l) => (l.cantidad != null ? `${l.codigo}\t${l.cantidad}` : l.codigo)).join('\n'))
    setTitulo(data.titulo ?? ''); setObs(data.observaciones ?? '')
    setMeta({ id: data.id, numero: data.numero, version: data.version, creado: data.creado, creado_por: data.creado_por, modificado: data.modificado, modificado_por: data.modificado_por })
    setDirty(false); setAviso(''); setFiltro('todos'); setError('')
    setCarga((c) => c + 1)
  }

  async function guardar(comoNueva = false) {
    const m = comoNueva ? null : meta
    if (!cuentaCotizada || !lineas.length) return
    setGuardando(true); setError('')
    const fila = {
      cod_cliente: cuentaCotizada.cod_cliente, nombre_cliente: cuentaCotizada.nombre, pais: cuentaCotizada.pais,
      titulo: titulo.trim() || null, observaciones: obs.trim() || null, items: lineas,
      total_fob: lineas.reduce((t, l) => t + (recalcular(l, pct).total ?? 0), 0) || null,
    }
    const q = m
      ? supabase.from('cotizaciones').update(fila).eq('id', m.id).eq('version', m.version).select().maybeSingle()
      : supabase.from('cotizaciones').insert(fila).select().single()
    const { data, error } = await q
    setGuardando(false)
    if (error) { setError('No se pudo guardar: ' + error.message); return }
    if (!data) { setAviso('Otro usuario guardó cambios en esta cotización mientras la editabas. Recargala para ver su versión (tus cambios no guardados se pierden) o guardá como nueva.'); return }
    setMeta({ id: data.id, numero: data.numero, version: data.version, creado: data.creado, creado_por: data.creado_por, modificado: data.modificado, modificado_por: data.modificado_por })
    setDirty(false); setAviso('')
  }

  async function recargar() {
    if (!meta) return
    const { data } = await supabase.from('cotizaciones').select('*').eq('id', meta.id).single()
    if (data) cargarGuardada(data)
  }

  function guardarComoNueva() { setAviso(''); guardar(true) }

  function nueva() {
    if (dirty && !confirm('Hay cambios sin guardar. ¿Empezar una cotización nueva igual?')) return
    setMeta(null); setLineas([]); setCuentaCotizada(null); setTexto(''); setCuentaTxt('')
    setTitulo(''); setObs(''); setDirty(false); setAviso(''); setError('')
  }

  // aviso en tiempo real si otro usuario guarda la misma cotización
  useEffect(() => {
    if (!meta) return
    const ch = supabase.channel('cot-' + meta.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'cotizaciones', filter: `id=eq.${meta.id}` }, (p: any) => {
        if (p.new.version > meta.version && p.new.modificado_por !== email)
          setAviso(`${p.new.modificado_por ?? 'Otro usuario'} guardó cambios a las ${new Date(p.new.modificado).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}.`)
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [meta?.id, meta?.version])

  // aviso al cerrar la pestaña con cambios sin guardar
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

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

  function setFobRev(orden: number, v: string): number | null {
    const val = parsearImporte(v)
    setLineas((ls) => ls.map((l) => (l.orden === orden ? { ...l, fob_rev: val } : l)))
    setDirty(true)
    return val
  }

  /** FOB U$S: si se borra o se deja igual al último precio facturado, deja de estar modificado. */
  function setFobMod(l: Linea, v: string): number | null {
    let val = parsearImporte(v)
    if (val != null && l.fob && Math.abs(val - l.fob) < 1e-9) val = null
    setLineas((ls) => ls.map((x) => (x.orden === l.orden ? { ...x, fob_mod: val } : x)))
    setDirty(true)
    return val
  }

  useEffect(() => {
    if (!menu) return
    const cerrar = () => setMenu(null)
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null) }
    window.addEventListener('click', cerrar); window.addEventListener('scroll', cerrar, true); window.addEventListener('keydown', tecla)
    return () => { window.removeEventListener('click', cerrar); window.removeEventListener('scroll', cerrar, true); window.removeEventListener('keydown', tecla) }
  }, [menu])

  /** Navegación tipo Excel en FOB U$S y FOB revisado. */
  function guardarOriginal(e: React.FocusEvent<HTMLInputElement>) {
    e.target.dataset.orig = e.target.value
    e.target.select()
  }
  function enfocar(col: 'mod' | 'rev', idx: number) {
    const el = document.querySelector<HTMLInputElement>(`input[data-col="${col}"][data-idx="${idx}"]`)
    if (el) { el.focus(); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return true }
    return false
  }
  function navegar(e: React.KeyboardEvent<HTMLInputElement>, col: 'mod' | 'rev', idx: number) {
    const el = e.currentTarget
    const sinDestino = () => el.blur() // última fila: solo guarda
    switch (e.key) {
      case 'Enter':
        e.preventDefault()
        if (!enfocar(col, e.shiftKey ? idx - 1 : idx + 1)) sinDestino()
        break
      case 'ArrowDown':
        e.preventDefault(); if (!enfocar(col, idx + 1)) sinDestino(); break
      case 'ArrowUp':
        e.preventDefault(); if (!enfocar(col, idx - 1)) sinDestino(); break
      case 'Tab':
        e.preventDefault()
        if (!e.shiftKey) { if (!(col === 'mod' ? enfocar('rev', idx) : enfocar('mod', idx + 1))) sinDestino() }
        else { if (!(col === 'rev' ? enfocar('mod', idx) : enfocar('rev', idx - 1))) sinDestino() }
        break
      case 'Escape':
        e.preventDefault()
        el.value = el.dataset.orig ?? el.value
        el.blur()
        break
    }
  }

  /** Cambio manual del código Taranto: busca ese código en la lista Penta y trae costo y precios. */
  async function cambiarTaranto(l: Linea, valor: string) {
    const nuevo = valor.trim()
    if ((nuevo || null) === (l.cod_taranto === 'Sin E.' ? null : l.cod_taranto)) return
    let fila: any = null
    if (nuevo) {
      const { data } = await supabase.from('competencia_taranto').select('*').ilike('cod_taranto', nuevo.replace(/[%_\\]/g, '\\$&')).order('seq').limit(1)
      fila = data?.[0] ?? null
    }
    const num = (v: any) => (v == null ? 0 : Number(v))
    const general = num(fila?.precio_general)
    const delPais = colCliente ? num(fila?.[colCliente]) : 0
    const valores: Partial<Linea> = {
      cod_taranto: nuevo || 'Sin E.', comp_costo: num(fila?.costo), comp_general: general,
      comp_fob: delPais || general, comp_aproximada: false,
      comp_chile: num(fila?.chile), comp_peru: num(fila?.peru), comp_paraguay: num(fila?.paraguay), comp_uruguay: num(fila?.uruguay),
      comp_colombia: num(fila?.colombia), comp_usa: num(fila?.usa), comp_ca: num(fila?.ca), comp_venezuela: num(fila?.venezuela),
    }
    valores.comp_markup = valores.comp_fob && valores.comp_costo ? valores.comp_fob / valores.comp_costo : 0
    setLineas((ls) => ls.map((x) => (x.orden !== l.orden ? x : {
      ...x, ...valores, tar_mod: true, tar_sin_penta: !!nuevo && !fila, tar_orig: x.tar_orig ?? camposTaranto(x),
    })))
    setDirty(true)
  }

  function restaurarTaranto(l: Linea) {
    if (!l.tar_orig) return
    setLineas((ls) => ls.map((x) => (x.orden !== l.orden ? x : { ...x, ...x.tar_orig, tar_mod: false, tar_sin_penta: false, tar_orig: undefined })))
    setCarga((c) => c + 1); setDirty(true)
  }

  /** Guarda la equivalencia como permanente (manual): la usan todas las cotizaciones y el MASTER no la pisa. */
  async function guardarEquivalencia(l: Linea) {
    if (!l.cod_publico) return
    const tar = l.cod_taranto && l.cod_taranto !== 'Sin E.' ? l.cod_taranto : null
    if (!confirm(tar ? `¿Guardar ${tar} como equivalencia Taranto permanente de ${l.cod_publico}? La van a usar todas las cotizaciones.`
                     : `¿Quitar la equivalencia Taranto de ${l.cod_publico} para todas las cotizaciones?`)) return
    const { data: ex } = await supabase.from('equivalencias_taranto').select('id,seq').ilike('cod_illinois', l.cod_publico).order('seq')
    const seq = ex?.[0]?.seq ?? 900000 + l.orden
    if (ex?.length) {
      const { error } = await supabase.from('equivalencias_taranto').delete().in('id', ex.map((x: any) => x.id))
      if (error) { setError('No se pudo guardar la equivalencia: ' + error.message); return }
    }
    if (tar) {
      const { error } = await supabase.from('equivalencias_taranto').insert({ seq, cod_illinois: l.cod_publico, cod_taranto: tar, aproximada: false })
      if (error) { setError('No se pudo guardar la equivalencia: ' + error.message); return }
    }
    setLineas((ls) => ls.map((x) => (x.orden !== l.orden ? x : { ...x, tar_mod: false, tar_orig: undefined })))
    setAviso(''); setError('')
    alert(tar ? `Equivalencia guardada: ${l.cod_publico} → ${tar}` : `Equivalencia quitada para ${l.cod_publico}`)
  }

  function toggleTarget(orden: number) {
    setLineas((ls) => ls.map((l) => (l.orden === orden ? { ...l, target: !l.target } : l)))
    setDirty(true)
  }

  const cuenta = {
    inexistentes: lineas.filter((l) => !l.existe).length,
    sincosto: lineas.filter((l) => l.existe && l.costo_total == null).length,
    sinventas: lineas.filter((l) => l.existe && l.nivel === 'sin ventas').length,
    repetidos: lineas.filter((l) => l.repetido).length,
    target: lineas.filter((l) => l.target).length,
  }
  const visibles = lineas.filter((l) =>
    filtro === 'todos' ? true :
    filtro === 'inexistentes' ? !l.existe :
    filtro === 'sincosto' ? l.existe && l.costo_total == null :
    filtro === 'sinventas' ? l.existe && l.nivel === 'sin ventas' :
    filtro === 'target' ? !!l.target : l.repetido)
    .filter((l) => {
      const terms = filtroPub.toLowerCase().split(/[\s,;]+/).filter(Boolean)
      if (!terms.length) return true
      const pub = (l.cod_publico ?? '').toLowerCase()
      return terms.some((t) => pub.includes(t))
    })
  const colCliente = cuentaCotizada ? mapaPaises[(cuentaCotizada.pais ?? '').toLowerCase()] : undefined
  const totalFob = lineas.reduce((s, l) => s + (recalcular(l, pct).total ?? 0), 0)

  return (
    <main className="contenido">
      <section className="panel">
        <div className="campo">
          <label>CLIENTE</label>
          <input list="lista-clientes" value={cuentaTxt} onChange={(e) => setCuentaTxt(e.target.value)}
            placeholder="Buscá por código o nombre…" className="input-cuenta" />
          <datalist id="lista-clientes">
            {clientes.map((c) => <option key={c.cod_cliente} value={`${c.cod_cliente} — ${c.nombre ?? ''} (${c.pais ?? ''})`} />)}
          </datalist>
          {cliente && <div className="detalle-cuenta"><b>{cliente.nombre}</b> · {cliente.pais}</div>}
          {!cliente && cuentaTxt.trim() && clientes.length > 0 && <div className="sub">Cliente no encontrado: elegí de la lista.</div>}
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
          <div className="barra-guardar">
            <div className="estado-cot">
              {meta ? <><b>Cotización N° {meta.numero}</b> · creada por {meta.creado_por} el {fmtFechaHora(meta.creado)}
                {meta.version > 1 && <> · última modificación: {meta.modificado_por}, {fmtFechaHora(meta.modificado)}</>}</>
                : <b>Cotización sin guardar</b>}
              {dirty && <span className="sin-guardar"> · cambios sin guardar</span>}
            </div>
            <input className="input-titulo" placeholder="Título (ej. Pedido enero AMSA)" value={titulo} onChange={(e) => { setTitulo(e.target.value); setDirty(true) }} />
            <input className="input-obs" placeholder="Observaciones" value={obs} onChange={(e) => { setObs(e.target.value); setDirty(true) }} />
            <button className="btn" onClick={() => guardar()} disabled={guardando || (!dirty && !!meta)}>{guardando ? 'Guardando…' : meta ? 'Guardar cambios' : 'Guardar cotización'}</button>
            <button className="btn-sec" onClick={nueva}>Nueva</button>
          </div>
          {aviso && <div className="aviso-conflicto">{aviso} <button className="btn-sec" onClick={recargar}>Recargar</button>
            <button className="btn-sec" onClick={guardarComoNueva}>Guardar como nueva</button></div>}
          <div className="resumen">
            <div className="titulo-res">
              Cliente <b>{cuentaCotizada.cod_cliente}</b> — {cuentaCotizada.nombre} · {cuentaCotizada.pais}
              {cliente && cliente.cod_cliente !== cuentaCotizada.cod_cliente && <span className="aviso"> · Cambiaste el cliente: volvé a cotizar</span>}
            </div>
            <div className="chips">
              <Chip activo={filtro === 'todos'} onClick={() => setFiltro('todos')}>Todos {lineas.length}</Chip>
              <Chip tipo="rojo" activo={filtro === 'inexistentes'} n={cuenta.inexistentes} onClick={() => setFiltro('inexistentes')}>Inexistentes</Chip>
              <Chip tipo="naranja" activo={filtro === 'sincosto'} n={cuenta.sincosto} onClick={() => setFiltro('sincosto')}>Sin costo</Chip>
              <Chip tipo="gris" activo={filtro === 'sinventas'} n={cuenta.sinventas} onClick={() => setFiltro('sinventas')}>Sin ventas</Chip>
              <Chip tipo="amarillo" activo={filtro === 'repetidos'} n={cuenta.repetidos} onClick={() => setFiltro('repetidos')}>Repetidos</Chip>
              <Chip tipo="violeta" activo={filtro === 'target'} n={cuenta.target} onClick={() => setFiltro('target')}>Target a revisar</Chip>
              {totalFob > 0 && <span className="total">Total FOB: U$S {fmtUSD(totalFob)}</span>}
              <button className="btn" onClick={async () => { const { exportarExcel } = await import('./excel'); await exportarExcel(lineas, pct, cuentaCotizada.cod_cliente, cuentaCotizada.nombre ?? '', cuentaCotizada.pais ?? '', colCliente) }}>Exportar a Excel</button>
            </div>
          </div>
          <div className="tabla-wrap">
            <table>
              <thead>
                <tr className="grupos">
                  <th colSpan={6}>Producto</th>
                  <th colSpan={1}>Costo (U$S)</th>
                  <th colSpan={5} className="g-precio">Precio (U$S)</th>
                  <th colSpan={5}>Último precio facturado</th>
                  <th colSpan={4 + PAISES_COMP.length}>Competencia Taranto (U$S)</th>
                </tr>
                <tr>
                  <th>#</th><th>Cant.</th><th>Código</th><th className="th-filtro">Cód. público
                    <input className="filtro-col" placeholder="Filtrar…" title="Uno o varios códigos, separados por coma o espacio (también se pueden pegar desde Excel)"
                      value={filtroPub} onChange={(e) => setFiltroPub(e.target.value)} onClick={(e) => e.stopPropagation()}
                      onPaste={(e) => { e.preventDefault(); const t = e.clipboardData.getData('text').split(/[\r\n\t]+/).map((x) => x.trim()).filter(Boolean).join(', '); setFiltroPub((f) => (f.trim() ? f.trim().replace(/,$/, '') + ', ' : '') + t) }} />
                    {filtroPub && <button className="limpiar-filtro" title="Quitar filtro" onClick={() => setFiltroPub('')}>×</button>}</th><th>Marca</th><th className="desc">Descripción</th>
                  <th>Costo total</th>
                  <th>FOB U$S</th><th>FOB revisado</th><th className="th-margen">% Margen</th><th>Markup</th><th>Total</th>
                  <th>Nivel</th><th>Precio venta</th><th>Fecha</th><th>Cliente</th><th>País</th>
                  <th>Código</th><th>Costo</th><th>General</th>
                  {PAISES_COMP.map(([k, t]) => <th key={k} className={k === colCliente ? 'th-pais' : ''}>{t}</th>)}
                  <th>FOB ref.</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((l, idx) => {
                  const c = recalcular(l, pct)
                  const cls = [l.repetido && 'repetido', !l.existe && 'inexistente'].filter(Boolean).join(' ')
                  return (
                    <tr key={`${carga}-${l.orden}`} className={cls}>
                      <td className="n">{l.orden}</td>
                      <td className="n">{l.cantidad ?? ''}</td>
                      <td className="cod">{l.codigo}{l.repetido && <span className="badge amarillo" title="Código repetido">R</span>}</td>
                      <td>{l.existe ? l.cod_publico : <span className="badge rojo">No existe</span>}</td>
                      <td>{l.marca}</td>
                      <td className="desc" title={l.descripcion ?? ''}>{l.descripcion}</td>
                      <td className="n">{l.existe && c.costoTotal == null ? <span className="badge naranja">Sin costo</span> : fmtUSD(c.costoTotal)}</td>
                      <td className="n" onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, orden: l.orden, tipo: 'fob' }) }}>
                        <input className={'fob-rev' + (l.target ? ' target' : l.fob_mod != null ? ' mod' : '')} inputMode="decimal"
                        defaultValue={(l.fob_mod ?? l.fob) ? fmtUSD(l.fob_mod ?? l.fob) : ''}
                        title={(l.target ? 'Target del cliente, a revisar. ' : '') + (l.fob_mod != null ? `Último precio facturado: ${l.fob ? fmtUSD(l.fob) : 'sin ventas'}` : '')}
                        onBlur={(e) => { const n = setFobMod(l, e.target.value); const v = n ?? l.fob; e.target.value = v ? fmtUSD(v) : '' }}
                        data-col="mod" data-idx={idx} onFocus={guardarOriginal} onKeyDown={(e) => navegar(e, 'mod', idx)} /></td>
                      <td className="n"><input className={'fob-rev' + (l.fob_rev != null ? ' rev' : '')} inputMode="decimal"
                        defaultValue={l.fob_rev != null ? fmtUSD(l.fob_rev) : ''}
                        onBlur={(e) => { const n = setFobRev(l.orden, e.target.value); e.target.value = n != null ? fmtUSD(n) : '' }}
                        data-col="rev" data-idx={idx} onFocus={guardarOriginal} onKeyDown={(e) => navegar(e, 'rev', idx)} /></td>
                      <td className={'n margen ' + (c.margen < 0 ? 'neg' : '')}>{c.fob ? fmtPct(c.margen) : ''}</td>
                      <td className="n">{c.fob && c.costoTotal ? fmtPct(c.markup) : ''}</td>
                      <td className="n">{fmtUSD(c.total)}</td>
                      <td><span className={'nivel ' + l.nivel.replace(' ', '-')}>{NIVEL[l.nivel]}</span></td>
                      <td className="n">{l.fob ? fmtUSD(l.fob) : ''}</td>
                      <td>{fmtFecha(l.fecha)}</td>
                      <td className="cli" title={l.cliente_hist ?? ''}>{l.cliente_hist}</td>
                      <td>{l.pais_hist}</td>
                      <td onContextMenu={(e) => { if (!l.existe) return; e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, orden: l.orden, tipo: 'tar' }) }}>
                        {l.existe ? <input className={'fob-rev cod-tar' + (l.tar_mod ? ' mod' : '') + (l.comp_aproximada && !l.tar_mod ? ' aprox' : '')}
                          defaultValue={l.cod_taranto && l.cod_taranto !== 'Sin E.' ? l.cod_taranto : ''} placeholder="Sin E."
                          title={(l.comp_aproximada && !l.tar_mod ? 'Equivalencia aproximada (TARANTO +CERCANO). ' : '') + (l.tar_mod ? `Cambiado a mano (original: ${l.tar_orig?.cod_taranto ?? '—'}). ` : '') + (l.tar_sin_penta ? 'No está en la lista Penta. ' : '') + 'Clic derecho: más opciones'}
                          onFocus={guardarOriginal}
                          onBlur={(e) => cambiarTaranto(l, e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = e.currentTarget.dataset.orig ?? ''; e.currentTarget.blur() } }} />
                          : ''}
                        {l.tar_sin_penta && <span className="badge naranja" title="El código no está en la lista Penta">No en Penta</span>}</td>
                      <td className="n">{l.comp_costo ? fmtUSD(l.comp_costo) : ''}</td>
                      <td className="n">{l.comp_general ? fmtUSD(l.comp_general) : '-'}</td>
                      {PAISES_COMP.map(([k]) => {
                        const v = l[`comp_${k}` as keyof Linea] as number
                        return <td key={k} className={'n' + (k === colCliente && v ? ' pais-cliente' : '')}>{v ? fmtUSD(v) : '-'}</td>
                      })}
                      <td className="n">{l.comp_fob ? fmtUSD(l.comp_fob) : ''}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {menu && (() => {
            const l = lineas.find((x) => x.orden === menu.orden)
            if (!l) return null
            return (
              <div className="menu-ctx" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
                {menu.tipo === 'fob' ? (
                  <button onClick={() => { toggleTarget(l.orden); setMenu(null) }}>
                    <span className="muestra-violeta" />{l.target ? 'Quitar target' : 'Marcar como target del cliente'}
                  </button>
                ) : (<>
                  {l.tar_mod && <button onClick={() => { setMenu(null); guardarEquivalencia(l) }}>💾 Guardar como equivalencia permanente</button>}
                  {l.tar_mod && <button onClick={() => { setMenu(null); restaurarTaranto(l) }}>↩ Volver a la equivalencia original ({l.tar_orig?.cod_taranto ?? 'Sin E.'})</button>}
                  {!l.tar_mod && <button disabled>Escribí otro código en la celda para cambiar la equivalencia</button>}
                </>)}
              </div>
            )
          })()}
          <p className="nota">Costo total = Costo primo + Indirectos + {(pct * 100).toFixed(1)}% del FOB. Código Taranto en rojo = equivalencia aproximada (+CERCANO); se puede cambiar escribiendo otro código (queda en naranja y trae los precios de Penta; clic derecho para guardarlo como permanente). FOB ref. Taranto = precio del país del cliente (en verde) o, si no hay, el general. Margen, markup y total se calculan con el FOB revisado (verde) si lo hay; si no, con el FOB U$S (naranja si fue modificado). Clic derecho sobre FOB U$S para marcarlo como target del cliente (violeta) y que se revise. Precio venta es el último precio
            facturado (Factura E) a la cuenta; si no hay, en el país; si no, a cualquier cliente. </p>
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
