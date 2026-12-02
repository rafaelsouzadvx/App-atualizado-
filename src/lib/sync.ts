import { useDB } from '../store/data'
import { confirmDialog, toast } from '../store/ui'

/** Sincronização com o banco de dados (Railway). Sem chave configurada, o app funciona só neste aparelho. */
const API = 'https://jatwash-api-production.up.railway.app'
const KEY_LS = 'jat-sync-key'
const VER_LS = 'jat-sync-ver'

export type SyncState = 'off' | 'syncing' | 'ok' | 'error'
let state: SyncState = 'off'
let message = ''
const listeners = new Set<() => void>()
const setState = (s: SyncState, m = '') => {
  state = s
  message = m
  listeners.forEach((l) => l())
}
export const getSyncState = () => ({ state, message })
export const onSyncChange = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

const read = (k: string) => {
  try {
    return localStorage.getItem(k) ?? ''
  } catch {
    return ''
  }
}
const write = (k: string, v: string) => {
  try {
    if (v) localStorage.setItem(k, v)
    else localStorage.removeItem(k)
  } catch {
    /* sem armazenamento */
  }
}

export const getSyncKey = () => read(KEY_LS)

const snapshot = () => {
  const s = useDB.getState()
  return { clients: s.clients, vehicles: s.vehicles, services: s.services, orders: s.orders, quotes: s.quotes, transactions: s.transactions, products: s.products, inspections: s.inspections, cashRegisters: s.cashRegisters, settings: s.settings, anchor: s.anchor }
}
const refs = () => Object.values(snapshot())

async function call(path: string, init?: RequestInit) {
  const res = await fetch(API + path, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${getSyncKey()}`, ...init?.headers } })
  const body = await res.json().catch(() => ({}))
  return { status: res.status, body: body as { data?: Record<string, unknown> | null; version?: number; error?: string } }
}

let applying = false
let pushing = false
let timer: ReturnType<typeof setTimeout> | undefined
let last: unknown[] = []

const apply = (data: Record<string, unknown>, version: number) => {
  applying = true
  useDB.setState({ ...data })
  last = refs()
  applying = false
  write(VER_LS, String(version))
}

async function push() {
  if (pushing || !getSyncKey()) return
  pushing = true
  setState('syncing')
  try {
    const r = await call('/state', { method: 'PUT', body: JSON.stringify({ data: snapshot(), baseVersion: Number(read(VER_LS)) || 0 }) })
    if (r.status === 200 && r.body.version) {
      write(VER_LS, String(r.body.version))
      setState('ok')
    } else if (r.status === 409) {
      // outro aparelho salvou antes: traz o que está no banco para não sobrescrever
      const g = await call('/state')
      if (g.body.data && g.body.version) apply(g.body.data, g.body.version)
      toast('Dados atualizados de outro aparelho. Refaça a última alteração.', 'info')
      setState('ok')
    } else if (r.status === 401) {
      setState('error', 'Chave inválida')
    } else {
      setState('error', 'Falha ao salvar')
    }
  } catch {
    setState('error', 'Sem conexão — salvo só neste aparelho')
  } finally {
    pushing = false
  }
}

const schedule = () => {
  clearTimeout(timer)
  timer = setTimeout(push, 1500)
}

/** Busca o estado do banco. Em aparelho já sincronizado, só aplica se houver versão mais nova. */
export async function pull(first = false) {
  if (!getSyncKey()) return
  setState('syncing')
  try {
    const r = await call('/state')
    if (r.status === 401) return setState('error', 'Chave inválida')
    if (r.status !== 200) return setState('error', 'Falha ao conectar')
    const known = Number(read(VER_LS)) || 0
    const ver = r.body.version ?? 0
    if (!r.body.data || ver === 0) {
      write(VER_LS, '')
      await push() // banco vazio: envia os dados deste aparelho
      return
    }
    if (first && known === 0) {
      const useDb = await confirmDialog({
        title: 'O banco já tem dados',
        message: 'Usar os dados do banco substitui o que está neste aparelho. Se escolher manter este aparelho, o banco é sobrescrito.',
        confirmLabel: 'Usar o banco',
      })
      if (useDb) {
        apply(r.body.data, ver)
        toast('Dados do banco carregados')
      } else {
        write(VER_LS, String(ver))
        await push()
        return
      }
    } else if (ver > known && !timer) {
      apply(r.body.data, ver)
    }
    setState('ok')
  } catch {
    setState('error', 'Sem conexão — salvo só neste aparelho')
  }
}

export async function enableSync(key: string) {
  write(KEY_LS, key.trim())
  write(VER_LS, '')
  if (!key.trim()) return setState('off')
  await pull(true)
}

let started = false
export function startSync() {
  if (started) return
  started = true
  last = refs()
  useDB.subscribe(() => {
    if (applying || !getSyncKey()) return
    const now = refs()
    if (now.some((x, i) => x !== last[i])) {
      last = now
      schedule()
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void pull()
  })
  window.addEventListener('online', () => void push())
  if (getSyncKey()) void pull(true)
}
