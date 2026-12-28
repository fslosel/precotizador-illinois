import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { fmtFechaHora, fmtUSD } from './calc'

type Fila = {
  id: string; numero: number; cod_cliente: string; nombre_cliente: string | null; pais: string | null
  titulo: string | null; cant_items: number; total_fob: number | null
  creado: string; creado_por: string | null; modificado: string; modificado_por: string | null
}

export default function Guardadas({ onAbrir }: { onAbrir: (id: string) => void }) {
  const [filas, setFilas] = useState<Fila[]>([])
  const [busca, setBusca] = useState('')
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')

  async function cargar() {
    setCargando(true)
    const { data, error } = await supabase.from('cotizaciones')
      .select('id,numero,cod_cliente,nombre_cliente,pais,titulo,cant_items,total_fob,creado,creado_por,modificado,modificado_por')
      .order('modificado', { ascending: false }).limit(500)
    if (error) setError(error.message); else setFilas(data ?? [])
    setCargando(false)
  }
  useEffect(() => {
    cargar()
    const ch = supabase.channel('lista-cot')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cotizaciones' }, () => cargar())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [])

  async function borrar(f: Fila) {
    if (!confirm(`¿Eliminar la cotización N° ${f.numero} (${f.nombre_cliente ?? f.cod_cliente})? No se puede deshacer.`)) return
    const { error } = await supabase.from('cotizaciones').delete().eq('id', f.id)
    if (error) setError(error.message); else cargar()
  }

  const b = busca.trim().toLowerCase()
  const vis = filas.filter((f) => !b || [f.numero, f.cod_cliente, f.nombre_cliente, f.pais, f.titulo, f.creado_por, f.modificado_por]
    .some((x) => String(x ?? '').toLowerCase().includes(b)))

  return (
    <main className="contenido">
      <section className="resultados">
        <div className="chips">
          <input className="input-cuenta" placeholder="Buscar por N°, cliente, país, título o usuario…" value={busca} onChange={(e) => setBusca(e.target.value)} style={{ minWidth: 360 }} />
          <span className="sub">{vis.length} cotización{vis.length === 1 ? '' : 'es'}</span>
        </div>
        {error && <p className="err">{error}</p>}
        <div className="tabla-wrap" style={{ marginTop: 10 }}>
          <table className="tabla-guardadas">
            <thead><tr>
              <th>N°</th><th>Cliente</th><th>País</th><th>Título</th><th>Ítems</th><th>Total FOB</th>
              <th>Creada</th><th>Por</th><th>Última modificación</th><th>Por</th><th></th>
            </tr></thead>
            <tbody>
              {cargando && <tr><td colSpan={11}>Cargando…</td></tr>}
              {!cargando && !vis.length && <tr><td colSpan={11}>No hay cotizaciones guardadas.</td></tr>}
              {vis.map((f) => (
                <tr key={f.id} className="clickable" onClick={() => onAbrir(f.id)}>
                  <td className="n"><b>{f.numero}</b></td>
                  <td>{f.cod_cliente} — {f.nombre_cliente}</td>
                  <td>{f.pais}</td>
                  <td>{f.titulo}</td>
                  <td className="n">{f.cant_items}</td>
                  <td className="n">{f.total_fob ? fmtUSD(f.total_fob) : ''}</td>
                  <td>{fmtFechaHora(f.creado)}</td><td>{f.creado_por}</td>
                  <td>{fmtFechaHora(f.modificado)}</td><td>{f.modificado_por}</td>
                  <td><button className="btn-link" onClick={(e) => { e.stopPropagation(); borrar(f) }}>Eliminar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  )
}
