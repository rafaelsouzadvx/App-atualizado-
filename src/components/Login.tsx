import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Lock } from 'lucide-react'
import { Avatar, Button, Input } from './ui'
import { Logo } from './Logo'
import { ROLE_LABEL, useAuth } from '../store/auth'

const MAX_TRIES = 5
const LOCK_SECONDS = 30

export function Login() {
  const allStaff = useAuth((s) => s.staff)
  const staff = useMemo(() => allStaff.filter((x) => x.active), [allStaff])
  const login = useAuth((s) => s.login)
  const [picked, setPicked] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [tries, setTries] = useState(0)
  const [lockedUntil, setLockedUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!lockedUntil) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [lockedUntil])

  const person = staff.find((x) => x.id === picked)
  const remaining = Math.max(0, Math.ceil((lockedUntil - now) / 1000))
  const locked = remaining > 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!picked || locked) return
    if (login(picked, pin)) return
    const n = tries + 1
    setPin('')
    if (n >= MAX_TRIES) {
      setTries(0)
      setNow(Date.now())
      setLockedUntil(Date.now() + LOCK_SECONDS * 1000)
      setError('')
    } else {
      setTries(n)
      setError(`PIN incorreto. Tentativas restantes: ${MAX_TRIES - n}`)
    }
  }

  return (
    <div className="app-bg grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="card p-5">
          {!person ? (
            <>
              <h1 className="text-lg font-semibold">Quem está entrando?</h1>
              <p className="mb-4 mt-0.5 text-sm text-muted">Escolha seu nome para continuar.</p>
              <ul className="space-y-2">
                {staff.map((s) => (
                  <li key={s.id}>
                    <button
                      onClick={() => {
                        setPicked(s.id)
                        setPin('')
                        setError('')
                      }}
                      className="flex w-full items-center gap-3 rounded-2xl border border-line-2 bg-surface-2 px-3 py-3 text-left transition hover:border-gold-500/50"
                    >
                      <Avatar name={s.name} size={42} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{s.name}</span>
                        <span className="block text-xs text-muted">{ROLE_LABEL[s.role]}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <form onSubmit={submit}>
              <button type="button" onClick={() => setPicked(null)} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
                <ArrowLeft size={16} /> Trocar usuário
              </button>
              <div className="mb-4 flex items-center gap-3">
                <Avatar name={person.name} size={46} />
                <div>
                  <p className="font-semibold">{person.name}</p>
                  <p className="text-xs text-muted">{ROLE_LABEL[person.role]}</p>
                </div>
              </div>
              <label className="mb-1.5 block text-[13px] font-medium text-muted" htmlFor="pin">
                PIN
              </label>
              <Input
                id="pin"
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                autoFocus
                maxLength={6}
                placeholder="••••"
                value={pin}
                disabled={locked}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              />
              {locked ? (
                <p className="mt-2 text-sm text-red-300">Muitas tentativas. Aguarde {remaining}s.</p>
              ) : (
                error && <p className="mt-2 text-sm text-red-300">{error}</p>
              )}
              <Button type="submit" variant="primary" size="lg" icon={Lock} className="mt-4 w-full" disabled={locked || pin.length < 4}>
                Entrar
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
