import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, veniaDeEnlace } from './supabase'
import Cotizador from './Cotizador'
import Guardadas from './Guardadas'
import Admin from './Admin'

const LOGO = import.meta.env.BASE_URL + 'illinois-logo.png'

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [cargando, setCargando] = useState(true)
  const [vista, setVista] = useState<'cotizar' | 'guardadas' | 'admin'>('cotizar')
  const [abrirId, setAbrirId] = useState<string | null>(null)
  const [autorizado, setAutorizado] = useState<boolean | null>(null)

  useEffect(() => {
    if (!session) { setAutorizado(null); return }
    supabase.rpc('es_autorizado').then(({ data }) => setAutorizado(!!data))
  }, [session?.user?.id])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setCargando(false) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (cargando) return <div className="centro">Cargando…</div>
  if (!session) return <Login />
  if (autorizado === null) return <div className="centro">Verificando acceso…</div>
  if (!autorizado) return (
    <div className="login"><div className="tarjeta">
      <img src={LOGO} alt="Juntas Illinois" className="logo-login" />
      <h2>Acceso no autorizado</h2>
      <p>El email <b>{session.user.email}</b> no está habilitado para usar el Pre Cotizador. Pedile acceso a un administrador.</p>
      <button className="btn" onClick={() => supabase.auth.signOut()}>Salir</button>
    </div></div>
  )
  return (
    <div className="app">
      <header className="barra">
        <img src={LOGO} alt="Juntas Illinois" className="logo" />
        <h1>PRE COTIZADOR DE EXPORTACIÓN</h1>
        <nav className="tabs">
          <button className={vista === 'cotizar' ? 'activo' : ''} onClick={() => setVista('cotizar')}>Cotizar</button>
          <button className={vista === 'guardadas' ? 'activo' : ''} onClick={() => setVista('guardadas')}>Cotizaciones guardadas</button>
          <button className={vista === 'admin' ? 'activo' : ''} onClick={() => setVista('admin')}>Administración</button>
          <FechaHoy />
        </nav>
        <div className="usuario">
          <span>{session.user.email}</span>
          <button className="btn-link" onClick={() => supabase.auth.signOut()}>Salir</button>
        </div>
      </header>
      <div style={{ display: vista === 'cotizar' ? 'block' : 'none' }}>
        <Cotizador abrirId={abrirId} onAbierta={() => setAbrirId(null)} email={session.user.email ?? ''} />
      </div>
      {vista === 'admin' && <Admin email={session.user.email ?? ''} />}
      {vista === 'guardadas' && <Guardadas onAbrir={(id) => { setAbrirId(id); setVista('cotizar') }} />}
    </div>
  )
}

/** Fecha de hoy en hora argentina: "30 de Diciembre de 2026". */
function fechaLarga() {
  const partes = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(new Date())
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? ''
  const mes = p('month')
  return `${p('day')} de ${mes.charAt(0).toUpperCase()}${mes.slice(1)} de ${p('year')}`
}

function FechaHoy() {
  const [fecha, setFecha] = useState(fechaLarga)
  // Se revisa cada minuto por si la app queda abierta de un día para el otro
  useEffect(() => {
    const t = setInterval(() => setFecha(fechaLarga()), 60_000)
    return () => clearInterval(t)
  }, [])
  return <span className="fecha-hoy">{fecha}</span>
}

function Login() {
  const [email, setEmail] = useState('')
  const [estado, setEstado] = useState<'inicio' | 'enviando' | 'enviado' | 'error'>('inicio')
  const [error, setError] = useState('')

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    setEstado('enviando')
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin + import.meta.env.BASE_URL },
    })
    if (error) {
      setEstado('error')
      setError(/signups not allowed|not found|otp/i.test(error.message)
        ? 'Ese email no está autorizado. Pedí acceso al administrador.'
        : error.message)
    } else setEstado('enviado')
  }

  return (
    <div className="login">
      <form className="tarjeta" onSubmit={enviar}>
        <img src={LOGO} alt="Juntas Illinois" className="logo-login" />
        <h2>Pre Cotizador de Exportación</h2>
        {veniaDeEnlace && estado === 'inicio' && (
          <div className="aviso-enlace">
            <b>No se pudo completar el ingreso con ese enlace.</b> Por seguridad, el enlace solo funciona en el mismo navegador
            donde lo pediste, una sola vez y dentro de los 5 minutos. Si estás en el celular, el correo puede haberlo abierto en su
            propio navegador: pedí un enlace nuevo acá y, en el email, <b>mantené apretado el enlace → "Abrir en Safari"</b>
            (o copialo y pegalo en esta misma ventana).
          </div>
        )}
        {estado === 'enviado' ? (
          <p className="ok">Te enviamos un enlace a <b>{email}</b>. Abrilo <b>en este mismo navegador</b> y dentro de los próximos 5 minutos. En el celular, si el correo lo abre en otra ventana, mantené apretado el enlace y elegí "Abrir en Safari" (o copialo y pegalo acá).</p>
        ) : (
          <>
            <label>Email corporativo</label>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@juntasillinois.com" autoFocus />
            <button className="btn" disabled={estado === 'enviando'}>{estado === 'enviando' ? 'Enviando…' : 'Recibir enlace de acceso'}</button>
            {estado === 'error' && <p className="err">{error}</p>}
            <p className="nota">No hace falta contraseña: te llega un enlace por email.</p>
          </>
        )}
      </form>
    </div>
  )
}
