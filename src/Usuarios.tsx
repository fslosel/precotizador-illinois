import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { fmtFechaHora } from './calc'

type U = { email: string; nombre: string | null; activo: boolean; es_admin: boolean; alta: string; alta_por: string | null; registrado: boolean; ultimo_ingreso: string | null }

export default function Usuarios({ onVolver, yo }: { onVolver: () => void; yo: string }) {
  const [lista, setLista] = useState<U[]>([])
  const [email, setEmail] = useState('')
  const [nombre, setNombre] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [soyAdmin, setSoyAdmin] = useState(false)

  async function cargar() {
    const { data, error } = await supabase.rpc('usuarios_estado')
    if (error) setError(error.message); else setLista(data ?? [])
  }
  useEffect(() => { cargar(); supabase.rpc('es_admin').then(({ data }) => setSoyAdmin(!!data)) }, [])

  async function invitar(em: string, nom: string | null) {
    setEnviando(true); setMsg(''); setError('')
    const { data, error } = await supabase.functions.invoke('invitar-usuario', { body: { email: em, nombre: nom } })
    setEnviando(false)
    if (error) {
      let detalle = error.message
      try { detalle = (await (error as any).context?.json())?.error ?? detalle } catch { /* sin detalle */ }
      setError(detalle); return
    }
    setMsg(data?.mensaje ?? 'Listo.'); setEmail(''); setNombre(''); cargar()
  }

  async function cambiarActivo(u: U) {
    if (u.activo && !confirm(`¿Dar de baja a ${u.email}? Ya no va a poder ver ni modificar datos.`)) return
    setMsg(''); setError('')
    const { error } = await supabase.from('usuarios_autorizados').update({ activo: !u.activo }).eq('email', u.email)
    if (error) setError(error.message); else { setMsg(u.activo ? `${u.email} quedó dado de baja.` : `${u.email} quedó habilitado de nuevo.`); cargar() }
  }

  return (
    <main className="contenido">
      <section className="resultados">
        <div className="chips">
          <button className="btn-sec" onClick={onVolver}>← Administración</button>
          <h2 style={{ margin: '0 12px 0 4px', fontSize: 17 }}>Usuarios</h2>
        </div>
        <p className="sub">Solo los usuarios de esta lista pueden ver y modificar datos. Al invitar a alguien le llega un email con el enlace de acceso.</p>
        {soyAdmin && <form className="form-invitar" onSubmit={(e) => { e.preventDefault(); invitar(email, nombre) }}>
          <input type="email" required placeholder="email@empresa.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input placeholder="Nombre (opcional)" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          <button className="btn" disabled={enviando}>{enviando ? 'Enviando…' : 'Invitar usuario'}</button>
        </form>}
        {msg && <p className="ok">{msg}</p>}
        {error && <p className="err">{error}</p>}
        <div className="tabla-wrap" style={{ marginTop: 10 }}>
          <table className="tabla-guardadas">
            <thead><tr><th>Email</th><th>Nombre</th><th>Estado</th><th>Último ingreso</th><th>Alta</th><th>Por</th><th></th></tr></thead>
            <tbody>
              {lista.map((u) => (
                <tr key={u.email} className={u.activo ? '' : 'inactivo'}>
                  <td><b>{u.email}</b>{u.email === yo.toLowerCase() && <span className="sub"> (vos)</span>}{u.es_admin && <span className="badge admin">Administrador</span>}</td>
                  <td>{u.nombre}</td>
                  <td>{!u.activo ? <span className="badge rojo">Dado de baja</span> : u.registrado ? <span className="nivel cliente">Activo</span> : <span className="nivel general">Invitación pendiente</span>}</td>
                  <td>{u.ultimo_ingreso ? fmtFechaHora(u.ultimo_ingreso) : '—'}</td>
                  <td>{fmtFechaHora(u.alta)}</td>
                  <td>{u.alta_por}</td>
                  <td className="acciones-fila">
                    {soyAdmin && u.activo && !u.ultimo_ingreso && <button className="btn-link" disabled={enviando} onClick={() => invitar(u.email, u.nombre)}>Reenviar invitación</button>}
                    {soyAdmin && u.email !== yo.toLowerCase() && !u.es_admin && <button className="btn-link" onClick={() => cambiarActivo(u)}>{u.activo ? 'Dar de baja' : 'Volver a habilitar'}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!soyAdmin && <p className="nota">Solo los administradores pueden invitar, dar de baja o volver a habilitar usuarios.</p>}
        <p className="nota">El servicio de email gratuito de Supabase permite pocos envíos por hora. Si una invitación no llega, la persona igual queda autorizada: puede ingresar pidiendo el enlace desde la pantalla de acceso.</p>
      </section>
    </main>
  )
}
