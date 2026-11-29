import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import type { Route } from '../lib/router'

export type Role = 'admin' | 'funcionario'

export interface Staff {
  id: string
  name: string
  role: Role
  pinHash: string
  active: boolean
}

export const ROLE_LABEL: Record<Role, string> = { admin: 'Administrador', funcionario: 'Funcionário' }

/** Telas que só o administrador enxerga */
const ADMIN_ONLY: Route[] = ['financeiro', 'relatorios', 'config', 'funcionarios']
export const canAccess = (role: Role | undefined, route: Route) => !!role && (role === 'admin' || !ADMIN_ONLY.includes(route))

// Hash simples e determinístico (não é criptografia: o app roda só no navegador, sem servidor)
const cyrb53 = (str: string) => {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}
export const hashPin = (pin: string) => cyrb53(`jatwash|${pin}`)
export const DEFAULT_PIN = '1234'

const seedStaff = (): Staff[] => [{ id: 'adm-1', name: 'Rafael', role: 'admin', pinHash: hashPin(DEFAULT_PIN), active: true }]

interface AuthState {
  staff: Staff[]
  currentId: string | null
  login: (id: string, pin: string) => boolean
  logout: () => void
  upsertStaff: (s: Staff) => void
  removeStaff: (id: string) => void
}

const safeStorage = createJSONStorage(() => {
  try {
    const k = '__t'
    localStorage.setItem(k, k)
    localStorage.removeItem(k)
    return localStorage
  } catch {
    const mem = new Map<string, string>()
    return {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    }
  }
})

export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      staff: seedStaff(),
      currentId: null,
      login: (id, pin) => {
        const s = get().staff.find((x) => x.id === id)
        if (!s || !s.active || s.pinHash !== hashPin(pin)) return false
        set({ currentId: id })
        return true
      },
      logout: () => set({ currentId: null }),
      upsertStaff: (s) =>
        set((st) => ({ staff: st.staff.some((x) => x.id === s.id) ? st.staff.map((x) => (x.id === s.id ? s : x)) : [...st.staff, s] })),
      removeStaff: (id) => set((st) => ({ staff: st.staff.filter((x) => x.id !== id), currentId: st.currentId === id ? null : st.currentId })),
    }),
    {
      name: 'jatwash-auth-v1',
      storage: safeStorage,
      version: 1,
      // nunca deixa o sistema sem um administrador ativo
      merge: (persisted, current) => {
        const p = persisted as Partial<AuthState> | undefined
        const merged = { ...current, ...p } as AuthState
        if (!merged.staff.some((s) => s.role === 'admin' && s.active)) return { ...merged, staff: seedStaff(), currentId: null }
        return merged
      },
    },
  ),
)

export const useCurrentUser = () => useAuth((s) => s.staff.find((x) => x.id === s.currentId && x.active))
