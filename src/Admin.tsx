import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { fmtFecha, fmtFechaHora, fmtUSD } from './calc'
import { BASES, type Tabla } from './bases'
import Usuarios from './Usuarios'

type Estado = { filas: number | null; ultima: { creado_por: string | null; aplicado: string | null; archivo: string | null } | null }
const ORDEN: Tabla[] = ['costos', 'productos', 'ventas', 'clientes', 'competencia_taranto', 'equivalencias_taranto']

export default function Admin({ email }: { email: string }) {
  const [estados, setEstados] = useState<Partial<Record<Tabla, Estado>>>({})
  const [importando, setImportando] = useState<Tabla | null>(null)
  const [editando, setEditando] = useState<Tabla | null>(null)
  const [usuarios, setUsuarios] = useState(false)

  async function cargarEstados() {
    const out: Partial<Record<Tabla, Estado>> = {}
    await Promise.all(ORDEN.map(async (t) => {
      const [{ count }, { data }] = await Promise.all([
        supabase.from(t).select('*', { count: 'exact', head: true }),
        supabase.from('import_lotes').select('creado_por,aplicado,archivo').eq('tabla', t).eq('estado', 'aplicado')
          .order('aplicado', { ascending: false }).limit(1),
      ])
      out[t] = { filas: count ?? null, ultima: data?.[0] ?? null }
    }))
    setEstados(out)
  }
  useEffect(() => { cargarEstados() }, [])

  if (usuarios) return <Usuarios yo={email} onVolver={() => setUsuarios(false)} />
  if (importando) return <Importar tabla={importando} onFin={() => { setImportando(null); cargarEstados() }} />
  if (editando) return <Editor tabla={editando} onVolver={() => { setEditando(null); cargarEstados() }} />

  return (
    <main className="contenido">
      <div className="grid-bases">
        <div className="tarjeta-base usuarios">
          <h3>Usuarios</h3>
          <p className="sub">Quién puede ingresar al cotizador. Invitar, reenviar invitación o dar de baja.</p>
          <div className="acciones"><button className="btn" onClick={() => setUsuarios(true)}>Administrar usuarios</button></div>
        </div>
        {ORDEN.map((t) => {
          const b = BASES[t], e = estados[t]
          return (
            <div key={t} className="tarjeta-base">
              <h3>{b.titulo}</h3>
              <p className="sub">Solapa original: <b>{b.solapa}</b> · {b.descripcion}</p>
              <p className="dato">{e?.filas != null ? e.filas.toLocaleString('es-AR') + ' registros' : '…'}</p>
              <p className="sub">{e?.ultima?.aplicado ? <>Última actualización: {fmtFechaHora(e.ultima.aplicado)} · {e.ultima.creado_por}</> : ' '}</p>
              <div className="acciones">
                <button className="btn-sec" onClick={() => setEditando(t)}>Ver / editar</button>
                <button className="btn" onClick={() => setImportando(t)}>{t === 'ventas' ? 'Agregar ventas desde Excel' : t === 'equivalencias_taranto' ? 'Actualizar desde MASTER' : 'Actualizar desde Excel'}</button>
              </div>
            </div>
          )
        })}
      </div>
    </main>
  )
}

/* ---------------- Importación ---------------- */

function Importar({ tabla, onFin }: { tabla: Tabla; onFin: () => void }) {
  const b = BASES[tabla]
  const [paso, setPaso] = useState<'archivo' | 'procesando' | 'revisar' | 'aplicando' | 'listo'>('archivo')
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [lote, setLote] = useState<string | null>(null)
  const [prev, setPrev] = useState<any>(null)
  const [archivo, setArchivo] = useState('')

  async function procesar(f: File | undefined) {
    if (!f) return
    setError(''); setPaso('procesando'); setArchivo(f.name)
    try {
      setMsg('Leyendo el archivo…')
      const { leerBase } = await import('./parsers')
      const { filas, hoja } = await leerBase(f, tabla)
      if (!filas.length) throw new Error('No encontré filas con datos en el archivo.')
      setMsg(`Hoja "${hoja}": ${filas.length.toLocaleString('es-AR')} filas. Subiendo…`)
      const { data: l, error: e1 } = await supabase.from('import_lotes').insert({ tabla, archivo: f.name, filas: filas.length }).select('id').single()
      if (e1) throw e1
      for (let i = 0; i < filas.length; i += 1000) {
        setMsg(`Subiendo ${Math.min(i + 1000, filas.length).toLocaleString('es-AR')} de ${filas.length.toLocaleString('es-AR')} filas…`)
        const { error } = await supabase.from('import_filas').insert(filas.slice(i, i + 1000).map((d, j) => ({ lote: l.id, n: i + j + 1, datos: d })))
        if (error) throw error
      }
      setMsg('Comparando con los datos actuales…')
      const { data: p, error: e2 } = await supabase.rpc('previsualizar_importacion', { p_lote: l.id })
      if (e2) throw e2
      setLote(l.id); setPrev(p); setPaso('revisar')
    } catch (e: any) { setError(e.message ?? String(e)); setPaso('archivo') }
  }

  async function aplicar() {
    if (!lote) return
    setPaso('aplicando'); setError('')
    const { error } = await supabase.rpc('aplicar_importacion', { p_lote: lote })
    if (error) { setError('No se pudo aplicar: ' + error.message); setPaso('revisar'); return }
    setPaso('listo')
  }

  async function cancelar() {
    if (lote) {
      await supabase.from('import_lotes').update({ estado: 'cancelado' }).eq('id', lote)
      await supabase.from('import_filas').delete().eq('lote', lote)
    }
    onFin()
  }

  const n = (x: any) => Number(x ?? 0).toLocaleString('es-AR')
  return (
    <main className="contenido">
      <section className="resultados importar">
        <h2>{tabla === 'ventas' ? 'Agregar ventas' : 'Actualizar'} · {b.titulo}</h2>
        {paso === 'archivo' && <>
          <p>Subí un Excel (.xlsx) con la <b>misma estructura que la solapa "{b.solapa}"</b> del archivo original (mismos encabezados).
            {tabla === 'ventas'
              ? ' Se agregan solo las ventas que no estén ya cargadas; las existentes no se tocan.'
              : tabla === 'equivalencias_taranto'
              ? ' Se usa el archivo MASTER (solapa "CARGA DATOS"). Se agregan y actualizan los códigos que trae el archivo; los que no vienen se conservan, y las correcciones manuales no se pisan.'
              : ' El listado reemplaza al actual completo: lo que no venga en el archivo se da de baja.'}</p>
          <p>Antes de guardar vas a ver un resumen de los cambios para confirmar.</p>
          <input type="file" accept=".xlsx" onChange={(e) => procesar(e.target.files?.[0])} />
          {error && <p className="err">{error}</p>}
          <div className="acciones"><button className="btn-sec" onClick={onFin}>Volver</button></div>
        </>}
        {(paso === 'procesando' || paso === 'aplicando') && <p className="procesando">{paso === 'aplicando' ? 'Aplicando cambios…' : msg}</p>}
        {paso === 'revisar' && prev && <>
          <p className="sub">Archivo: {archivo}</p>
          {prev.tipo === 'combinar' ? (
            <div className="kpis">
              <Kpi t="Equivalencias actuales" v={n(prev.actuales)} />
              <Kpi t="Códigos en el archivo" v={n(prev.filas_archivo)} />
              <Kpi t="Nuevas" v={n(prev.nuevos)} fuerte />
              <Kpi t="Con cambios" v={n(prev.cambios)} fuerte />
              <Kpi t="Sin cambios" v={n(prev.iguales)} />
              <Kpi t="Aproximadas (+CERCANO, en rojo)" v={n(prev.aproximadas)} alerta={prev.aproximadas > 0} />
              <Kpi t="Correcciones manuales que se respetan" v={n(prev.protegidos)} />
              <Kpi t="Sin equivalencia en el archivo (se conserva la actual)" v={n(prev.sin_equiv_conserva)} alerta={prev.sin_equiv_conserva > 0} />
              <Kpi t="No vienen en el archivo (se conservan)" v={n(prev.no_en_archivo)} />
              {prev.duplicados > 0 && <Kpi t="Repetidos en el archivo (se toma el primero)" v={n(prev.duplicados)} alerta />}
            </div>
          ) : prev.tipo === 'agregar' ? (
            <div className="kpis">
              <Kpi t="Filas en el archivo" v={n(prev.filas_archivo)} />
              <Kpi t="Ventas nuevas a agregar" v={n(prev.nuevas)} fuerte />
              <Kpi t="Ya cargadas (se ignoran)" v={n(prev.ya_cargadas)} />
              <Kpi t="Período de las nuevas" v={prev.desde ? `${fmtFecha(prev.desde)} – ${fmtFecha(prev.hasta)}` : '—'} />
              <Kpi t="Última venta cargada hoy" v={fmtFecha(prev.ultima_fecha_actual)} />
            </div>
          ) : (
            <div className="kpis">
              <Kpi t="Registros actuales" v={n(prev.actuales)} />
              <Kpi t="Filas en el archivo" v={n(prev.filas_archivo)} />
              <Kpi t="Nuevos" v={n(prev.nuevos)} fuerte />
              <Kpi t="Con cambios" v={n(prev.cambios)} fuerte />
              <Kpi t="Se dan de baja" v={n(prev.bajas)} alerta={prev.bajas > 0} />
              {prev.duplicados > 0 && <Kpi t="Duplicados en el archivo (se toma el primero)" v={n(prev.duplicados)} alerta />}
              {prev.sin_codigo > 0 && <Kpi t="Filas sin código (se ignoran)" v={n(prev.sin_codigo)} alerta />}
            </div>
          )}
          {prev.tipo === 'reemplazar' && prev.actuales > 100 && prev.filas_archivo < prev.actuales * 0.5 &&
            <p className="err">Atención: el archivo tiene menos de la mitad de los registros actuales. Si es un listado parcial, cancelá: se darían de baja {n(prev.bajas)} registros.</p>}
          {prev.muestra_cambios?.length > 0 && <Cambios filas={prev.muestra_cambios} />}
          {prev.protegidos_lista?.length > 0 && <ListaSimple titulo="Correcciones manuales que se respetan (el archivo trae otra equivalencia)"
            cols={['Código', 'Manual (se mantiene)', 'Archivo']} filas={prev.protegidos_lista.map((x: any) => [x.cod, x.manual, x.archivo])} />}
          {prev.sin_equiv_lista?.length > 0 && <ListaSimple titulo="En el archivo sin equivalencia Taranto, pero hoy tienen una (se conserva la actual)"
            cols={['Código', 'Equivalencia actual', 'Origen']} filas={prev.sin_equiv_lista.map((x: any) => [x.cod, x.actual, x.origen])} />}
          {prev.muestra_bajas?.length > 0 && <p className="sub">Ejemplos de bajas: {prev.muestra_bajas.join(', ')}{prev.bajas > 25 ? '…' : ''}</p>}
          {error && <p className="err">{error}</p>}
          <div className="acciones">
            <button className="btn-sec" onClick={cancelar}>Cancelar</button>
            <button className="btn" onClick={aplicar} disabled={prev.tipo === 'agregar' ? !prev.nuevas : prev.tipo === 'combinar' ? !(prev.nuevos || prev.cambios) : !(prev.nuevos || prev.cambios || prev.bajas)}>
              Confirmar actualización
            </button>
          </div>
        </>}
        {paso === 'listo' && <>
          <p className="ok">Listo: {b.titulo} quedó actualizado. Las próximas cotizaciones ya usan los datos nuevos.</p>
          <div className="acciones"><button className="btn" onClick={onFin}>Volver a Administración</button></div>
        </>}
      </section>
    </main>
  )
}

function ListaSimple({ titulo, cols, filas }: { titulo: string; cols: string[]; filas: any[][] }) {
  return (
    <div style={{ margin: '10px 0' }}>
      <p className="sub"><b>{titulo}</b> · {filas.length}</p>
      <div className="tabla-wrap" style={{ maxHeight: 220 }}>
        <table><thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{filas.map((f, i) => <tr key={i}>{f.map((v, j) => <td key={j} className={j === 0 ? 'cod' : ''}>{v ?? '—'}</td>)}</tr>)}</tbody></table>
      </div>
    </div>
  )
}

function Kpi({ t, v, fuerte, alerta }: { t: string; v: string; fuerte?: boolean; alerta?: boolean }) {
  return <div className={'kpi' + (fuerte ? ' fuerte' : '') + (alerta ? ' alerta' : '')}><span>{t}</span><b>{v}</b></div>
}

function Cambios({ filas }: { filas: any[] }) {
  const campos = Array.from(new Set(filas.flatMap((f) => Object.keys(f.despues).filter((k) => !['seq', 'actualizado', 'n'].includes(k) && String(f.antes[k] ?? '') !== String(f.despues[k] ?? '')))))
  const fmt = (v: any) => (typeof v === 'number' ? fmtUSD(v, 4) : v ?? '—')
  return (
    <div className="tabla-wrap" style={{ maxHeight: 320 }}>
      <table><thead><tr><th>Código</th>{campos.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{filas.map((f) => (
          <tr key={f.clave}><td className="cod">{f.clave}</td>
            {campos.map((c) => String(f.antes[c] ?? '') !== String(f.despues[c] ?? '')
              ? <td key={c} className="celda-cambio" title={`${fmt(f.antes[c])} → ${fmt(f.despues[c])}`}>
                  <div className="antes">{fmt(f.antes[c])}</div><div><b>{fmt(f.despues[c])}</b></div></td>
              : <td key={c} className="celda-cambio sub" title={String(fmt(f.despues[c]))}>{fmt(f.despues[c])}</td>)}
          </tr>))}</tbody></table>
      <p className="sub" style={{ padding: '4px 8px' }}>Muestra de hasta 25 registros con cambios.</p>
    </div>
  )
}

/* ---------------- Edición manual ---------------- */

type ColDef = { k: string; t: string; tipo?: 'num' | 'fecha' | 'bool'; ancho?: number; soloLectura?: boolean }
const EDITOR: Record<Tabla, { clave: string; buscar: string[]; orden: string; asc: boolean; cols: ColDef[] }> = {
  productos: { clave: 'cod_interno', buscar: ['cod_interno', 'cod_publico', 'descripcion', 'marca'], orden: 'cod_interno', asc: true, cols: [
    { k: 'cod_interno', t: 'Código interno' }, { k: 'cod_publico', t: 'Código público' }, { k: 'marca', t: 'Marca' },
    { k: 'descripcion', t: 'Descripción', ancho: 320 }, { k: 'grupo', t: 'Grupo' }, { k: 'estado', t: 'Estado', tipo: 'num' }, { k: 'estado_expo', t: 'Estado expo', tipo: 'num' }] },
  costos: { clave: 'cod_publico', buscar: ['cod_publico'], orden: 'cod_publico', asc: true, cols: [
    { k: 'cod_publico', t: 'Código público' }, { k: 'cp_sin_retenes', t: 'CP sin retenes', tipo: 'num' }, { k: 'costo_kit_rt', t: 'Costo kit RT', tipo: 'num' },
    { k: 'costo_primo', t: 'Costo primo', tipo: 'num' }, { k: 'indirectos', t: 'Indirectos', tipo: 'num' }, { k: 'variables', t: 'Variables', tipo: 'num' }, { k: 'costo_total', t: 'Costo total', tipo: 'num' }] },
  clientes: { clave: 'cod_cliente', buscar: ['cod_cliente', 'nombre', 'pais'], orden: 'nombre', asc: true, cols: [
    { k: 'cod_cliente', t: 'Código' }, { k: 'nombre', t: 'Nombre', ancho: 280 }, { k: 'id_fiscal', t: 'ID fiscal' }, { k: 'pais', t: 'País' }, { k: 'localidad', t: 'Localidad' }] },
  ventas: { clave: 'id', buscar: ['cod_interno', 'cod_publico', 'cod_cliente', 'nombre_cliente', 'nro_comprobante'], orden: 'fecha', asc: false, cols: [
    { k: 'fecha', t: 'Fecha', tipo: 'fecha' }, { k: 'cod_cliente', t: 'Cliente' }, { k: 'nombre_cliente', t: 'Nombre', ancho: 220 }, { k: 'pais', t: 'País' },
    { k: 'cod_interno', t: 'Cód. interno' }, { k: 'cod_publico', t: 'Cód. público' }, { k: 'cantidad', t: 'Cantidad', tipo: 'num' }, { k: 'precio', t: 'Precio', tipo: 'num' },
    { k: 'tipo_comprobante', t: 'Comprobante' }, { k: 'nro_comprobante', t: 'N°' }] },
  competencia_taranto: { clave: 'cod_taranto', buscar: ['cod_taranto', 'descripcion'], orden: 'cod_taranto', asc: true, cols: [
    { k: 'cod_taranto', t: 'Código' }, { k: 'descripcion', t: 'Descripción', ancho: 260 }, { k: 'costo', t: 'Costo', tipo: 'num' }, { k: 'precio_general', t: 'General', tipo: 'num' },
    { k: 'chile', t: 'Chile', tipo: 'num' }, { k: 'peru', t: 'Perú', tipo: 'num' }, { k: 'paraguay', t: 'Paraguay', tipo: 'num' }, { k: 'uruguay', t: 'Uruguay', tipo: 'num' },
    { k: 'colombia', t: 'Colombia', tipo: 'num' }, { k: 'usa', t: 'USA', tipo: 'num' }, { k: 'ca', t: 'Centroam.', tipo: 'num' }, { k: 'venezuela', t: 'Venezuela', tipo: 'num' }] },
  equivalencias_taranto: { clave: 'id', buscar: ['cod_illinois', 'cod_taranto', 'material_05'], orden: 'cod_illinois', asc: true, cols: [
    { k: 'cod_illinois', t: 'Código público Illinois' }, { k: '_cod_interno', t: 'Código interno', soloLectura: true, ancho: 80 },
    { k: '_descripcion', t: 'Descripción', soloLectura: true, ancho: 91 }, { k: 'cod_taranto', t: 'Código Taranto' }, { k: 'aproximada', t: 'Aproximada', tipo: 'bool', ancho: 30 },
    { k: 'origen', t: 'Origen', soloLectura: true, ancho: 80 }, { k: 'columna_origen', t: 'Columna MASTER', soloLectura: true, ancho: 150 },
    { k: 'material_05', t: 'Material 05' }] },
}

function Editor({ tabla, onVolver }: { tabla: Tabla; onVolver: () => void }) {
  const cfg = EDITOR[tabla]
  const [busca, setBusca] = useState('')
  const [filas, setFilas] = useState<any[]>([])
  const [cambios, setCambios] = useState<Record<string, Record<string, any>>>({})
  const [nueva, setNueva] = useState<Record<string, any> | null>(null)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  async function buscar() {
    setError(''); setMsg('')
    let q = supabase.from(tabla).select('*').order(cfg.orden, { ascending: cfg.asc }).limit(100)
    const b = busca.trim().replace(/[%,()]/g, ' ')
    if (b) q = q.or(cfg.buscar.map((c) => `${c}.ilike.%${b}%`).join(','))
    const { data, error } = await q
    if (error) { setError(error.message); return }
    let filasOk = data ?? []
    if (tabla === 'equivalencias_taranto' && filasOk.length) {
      // agrega código interno y descripción del producto (solo para mostrar)
      const pubs = Array.from(new Set(filasOk.map((f: any) => f.cod_illinois).filter(Boolean)))
      const { data: prods } = await supabase.from('productos').select('cod_interno,cod_publico,descripcion').in('cod_publico', pubs)
      const m = new Map((prods ?? []).map((p: any) => [String(p.cod_publico).toLowerCase(), p]))
      filasOk = filasOk.map((f: any) => {
        const p: any = m.get(String(f.cod_illinois ?? '').toLowerCase())
        return { ...f, _cod_interno: p?.cod_interno ?? '—', _descripcion: p?.descripcion ?? '' }
      })
    }
    setFilas(filasOk); setCambios({})
  }
  useEffect(() => { buscar() }, [tabla])

  const conv = (c: ColDef, v: string) => (v.trim() === '' ? null : c.tipo === 'num' ? Number(v.replace(',', '.')) : v.trim())

  async function guardarFila(f: any) {
    const ch = cambios[f[cfg.clave]]
    if (!ch) return
    const { error } = await supabase.from(tabla).update(ch).eq(cfg.clave, f[cfg.clave])
    if (error) { setError(error.message); return }
    setFilas((fs) => fs.map((x) => (x[cfg.clave] === f[cfg.clave] ? { ...x, ...ch } : x)))
    setCambios((c) => { const n = { ...c }; delete n[f[cfg.clave]]; return n })
    setMsg('Guardado.')
  }
  async function borrarFila(f: any) {
    const etiqueta = cfg.clave === 'id' ? cfg.cols.slice(0, 3).map((c) => f[c.k]).join(' · ') : f[cfg.clave]
    if (!confirm(`¿Eliminar el registro ${etiqueta}? No se puede deshacer.`)) return
    const { error } = await supabase.from(tabla).delete().eq(cfg.clave, f[cfg.clave])
    if (error) setError(error.message); else { setFilas((fs) => fs.filter((x) => x[cfg.clave] !== f[cfg.clave])); setMsg('Eliminado.') }
  }
  async function agregar() {
    if (!nueva) return
    const fila: Record<string, any> = { ...nueva }
    if (tabla === 'ventas' || tabla === 'equivalencias_taranto') {
      const { data } = await supabase.from(tabla).select('seq').order('seq', { ascending: tabla === 'ventas' }).limit(1)
      fila.seq = tabla === 'ventas' ? (data?.[0]?.seq ?? 1) - 1 : (data?.[0]?.seq ?? 0) + 1
    }
    const { error } = await supabase.from(tabla).insert(fila)
    if (error) { setError(error.message); return }
    setNueva(null); setMsg('Registro agregado.'); buscar()
  }

  return (
    <main className="contenido">
      <section className="resultados">
        <div className="chips">
          <button className="btn-sec" onClick={onVolver}>← Administración</button>
          <h2 style={{ margin: '0 12px 0 4px', fontSize: 17 }}>{BASES[tabla].titulo}</h2>
          <input className="input-cuenta" placeholder={'Buscar (' + cfg.buscar.join(', ').replace(/_/g, ' ') + ')…'} value={busca}
            onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && buscar()} style={{ minWidth: 320 }} />
          <button className="btn-sec" onClick={buscar}>Buscar</button>
          <button className="btn" onClick={() => setNueva({})} style={{ marginLeft: 'auto' }}>+ Agregar registro</button>
        </div>
        <p className="sub">Se muestran hasta 100 registros; usá la búsqueda para encontrar uno puntual. Editá la celda y tocá Guardar en la fila.
          {tabla === 'equivalencias_taranto' && ' Lo que corregís o agregás acá queda como "manual" y el archivo MASTER no lo pisa.'}</p>
        {msg && <p className="ok">{msg}</p>}
        {error && <p className="err">{error}</p>}
        <div className="tabla-wrap">
          <table className="tabla-editor">
            <thead><tr>{cfg.cols.map((c) => <th key={c.k}>{c.t}</th>)}<th></th></tr></thead>
            <tbody>
              {nueva && <tr className="fila-nueva">
                {cfg.cols.map((c) => <td key={c.k}>{c.soloLectura ? <span className="sub">{c.k === 'origen' ? 'manual' : ''}</span>
                  : c.tipo === 'bool' ? <input type="checkbox" onChange={(e) => setNueva({ ...nueva, [c.k]: e.target.checked })} />
                  : <input type={c.tipo === 'fecha' ? 'date' : 'text'} style={{ width: c.ancho ?? 110 }}
                  onChange={(e) => setNueva({ ...nueva, [c.k]: conv(c, e.target.value) })} />}</td>)}
                <td><button className="btn" onClick={agregar}>Agregar</button> <button className="btn-link" onClick={() => setNueva(null)}>Cancelar</button></td>
              </tr>}
              {filas.map((f) => {
                const id = f[cfg.clave], ch = cambios[id]
                return (
                  <tr key={id} className={ch ? 'editada' : ''}>
                    {cfg.cols.map((c) => (
                      <td key={c.k}>{c.soloLectura ? <span className={'sub' + (f[c.k] === 'manual' ? ' manual' : '')} title={String(f[c.k] ?? '')} style={{ display: 'inline-block', minWidth: c.ancho, maxWidth: c.ancho }}>{f[c.k] ?? ''}</span>
                        : c.tipo === 'bool' ? <input type="checkbox" defaultChecked={!!f[c.k]}
                          onChange={(e) => setCambios((x) => ({ ...x, [id]: { ...(x[id] ?? {}), [c.k]: e.target.checked } }))} />
                        : <input type={c.tipo === 'fecha' ? 'date' : 'text'} style={{ width: c.ancho ?? 110 }}
                        className={(c.tipo === 'num' ? 'num' : '') + (c.k === 'cod_taranto' && f.aproximada ? ' aprox' : '')} defaultValue={f[c.k] ?? ''}
                        onChange={(e) => setCambios((x) => ({ ...x, [id]: { ...(x[id] ?? {}), [c.k]: conv(c, e.target.value) } }))} />}</td>
                    ))}
                    <td className="acciones-fila">
                      <button className="btn" disabled={!ch} onClick={() => guardarFila(f)}>Guardar</button>
                      <button className="btn-link" onClick={() => borrarFila(f)}>Eliminar</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  )
}
