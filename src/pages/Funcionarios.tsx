import { useState } from 'react'
import { Plus, UserCog } from 'lucide-react'
import { Avatar, Badge, Button, Card, Empty, Field, Input, PageHeader, Row, Select, Sheet } from '../components/ui'
import { Switch } from '../components/forms'
import { DEFAULT_PIN, ROLE_LABEL, hashPin, useAuth, useCurrentUser, type Role, type Staff } from '../store/auth'
import { uid } from '../lib/utils'
import { confirmDialog, toast } from '../store/ui'

interface Draft {
  id?: string
  name: string
  role: Role
  pin: string
  active: boolean
}

const EMPTY: Draft = { name: '', role: 'funcionario', pin: '', active: true }

export default function Funcionarios() {
  const staff = useAuth((s) => s.staff)
  const upsertStaff = useAuth((s) => s.upsertStaff)
  const removeStaff = useAuth((s) => s.removeStaff)
  const me = useCurrentUser()
  const [draft, setDraft] = useState<Draft | null>(null)

  const usingDefault = !!me && me.pinHash === hashPin(DEFAULT_PIN)
  const activeAdmins = staff.filter((s) => s.role === 'admin' && s.active)
  const isLastAdmin = (id?: string) => activeAdmins.length === 1 && activeAdmins[0].id === id

  const edit = (s: Staff) => setDraft({ id: s.id, name: s.name, role: s.role, pin: '', active: s.active })

  const save = () => {
    if (!draft) return
    const name = draft.name.trim()
    if (!name) return toast('Informe o nome', 'error')
    const existing = staff.find((s) => s.id === draft.id)
    if (!existing && !/^\d{4,6}$/.test(draft.pin)) return toast('O PIN deve ter de 4 a 6 números', 'error')
    if (existing && draft.pin && !/^\d{4,6}$/.test(draft.pin)) return toast('O PIN deve ter de 4 a 6 números', 'error')
    if (existing && isLastAdmin(existing.id) && (draft.role !== 'admin' || !draft.active)) return toast('Precisa existir ao menos um administrador ativo', 'error')
    if (existing && existing.id === me?.id && !draft.active) return toast('Você não pode desativar o próprio acesso', 'error')
    upsertStaff({
      id: existing?.id ?? uid(),
      name,
      role: draft.role,
      active: draft.active,
      pinHash: draft.pin ? hashPin(draft.pin) : (existing?.pinHash ?? hashPin(draft.pin)),
    })
    toast(existing ? 'Funcionário atualizado' : 'Funcionário cadastrado')
    setDraft(null)
  }

  const del = async () => {
    const s = staff.find((x) => x.id === draft?.id)
    if (!s) return
    if (s.id === me?.id) return toast('Você não pode excluir o próprio acesso', 'error')
    if (isLastAdmin(s.id)) return toast('Precisa existir ao menos um administrador ativo', 'error')
    if (await confirmDialog({ title: `Excluir ${s.name}?`, message: 'Essa pessoa perde o acesso ao sistema.', confirmLabel: 'Excluir', danger: true })) {
      removeStaff(s.id)
      toast('Funcionário excluído')
      setDraft(null)
    }
  }

  return (
    <div>
      <PageHeader
        title="Funcionários"
        subtitle="Quem pode entrar no sistema e o que cada um pode ver"
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setDraft({ ...EMPTY })}>
            Novo funcionário
          </Button>
        }
      />
      {usingDefault && (
        <div className="mb-4 rounded-2xl border border-gold-500/40 bg-gold-500/10 p-4 text-sm text-gold-200">
          Seu PIN ainda é o padrão ({DEFAULT_PIN}). Toque no seu nome e troque por um PIN só seu.
        </div>
      )}
      <Card>
        {!staff.length && <Empty icon={UserCog} title="Nenhum funcionário" />}
        <ul>
          {staff.map((s) => (
            <li key={s.id}>
              <Row onClick={() => edit(s)}>
                <Avatar name={s.name} size={42} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {s.name} {s.id === me?.id && <span className="text-xs text-muted">(você)</span>}
                  </span>
                  <span className="block text-xs text-muted">{s.role === 'admin' ? 'Vê e altera tudo' : 'Sem Financeiro, Relatórios e Configurações'}</span>
                </span>
                <Badge tone={s.role === 'admin' ? 'gold' : 'blue'}>{ROLE_LABEL[s.role]}</Badge>
                {!s.active && <Badge tone="gray">Inativo</Badge>}
              </Row>
            </li>
          ))}
        </ul>
      </Card>

      <Sheet
        open={!!draft}
        onClose={() => setDraft(null)}
        title={draft?.id ? 'Editar funcionário' : 'Novo funcionário'}
        footer={
          <>
            {draft?.id && (
              <Button variant="danger" onClick={del}>
                Excluir
              </Button>
            )}
            <Button variant="primary" onClick={save}>
              Salvar
            </Button>
          </>
        }
      >
        {draft && (
          <div className="space-y-4">
            <Field label="Nome">
              <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Ex.: Everton" />
            </Field>
            <Field label="Perfil">
              <Select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as Role })}>
                <option value="funcionario">Funcionário</option>
                <option value="admin">Administrador</option>
              </Select>
            </Field>
            <p className="-mt-2 text-xs text-muted">Administrador vê tudo. Funcionário não acessa Financeiro, Relatórios, Configurações e Funcionários.</p>
            <Field label={draft.id ? 'Novo PIN' : 'PIN'}>
              <Input
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoComplete="new-password"
                value={draft.pin}
                onChange={(e) => setDraft({ ...draft, pin: e.target.value.replace(/\D/g, '') })}
              />
            </Field>
            <p className="-mt-2 text-xs text-muted">{draft.id ? 'Deixe em branco para manter o PIN atual.' : '4 a 6 números.'}</p>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Acesso ativo</span>
              <Switch checked={draft.active} onChange={(v) => setDraft({ ...draft, active: v })} />
            </div>
          </div>
        )}
      </Sheet>
    </div>
  )
}
