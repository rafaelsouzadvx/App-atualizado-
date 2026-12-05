import { useState } from 'react'
import { ArrowDownCircle, ArrowUpCircle, Car, Download, Lock, Pencil, Plus, Trash2, Unlock, Wallet } from 'lucide-react'
import { Badge, Button, Card, Chips, Empty, Field, Input, PageHeader, Sheet, Stat, Textarea } from '../components/ui'
import type { CashEntry, CashMethod, CashRegister } from '../lib/types'
import { fmtDate, money, nowTime, todayISO, uid } from '../lib/utils'
import { downloadXlsx, type Cell } from '../lib/xlsx'
import { useDB } from '../store/data'
import { confirmDialog, toast } from '../store/ui'

/** Módulo isolado: não lê nem altera OS, financeiro ou dashboard. */

const balance = (r: CashRegister) => r.entries.reduce((s, e) => s + (e.type === 'in' ? e.amount : -e.amount), r.openingBalance)
const METHODS: CashMethod[] = ['Dinheiro', 'Cartão', 'Pix']
const methodOf = (e: CashEntry): CashMethod => e.method ?? 'Dinheiro'
const signed = (e: CashEntry) => (e.type === 'in' ? e.amount : -e.amount)
/** dinheiro que deve estar fisicamente na gaveta */
const cashExpected = (r: CashRegister) => r.entries.filter((e) => methodOf(e) === 'Dinheiro').reduce((s, e) => s + signed(e), r.openingBalance)
const byMethod = (r: CashRegister, m: CashMethod) => r.entries.filter((e) => methodOf(e) === m).reduce((s, e) => s + signed(e), 0)

/** lavagens lançadas: entradas cujo nome é de uma lavagem (tabela atual + padrão) */
const washStats = (r: CashRegister, washNames: string[]) => {
  const names = new Set([...washNames, ...DEFAULT_LAVAGENS.map((w) => w.name)])
  const list = r.entries.filter((e) => e.type === 'in' && names.has(e.description))
  return { count: list.length, total: list.reduce((s, e) => s + e.amount, 0) }
}
/** quantidade e total por tipo de lavagem (entradas com o nome da lavagem) */
const washCounts = (r: CashRegister) => {
  const m = new Map<string, { count: number; total: number }>()
  for (const e of r.entries) {
    if (e.type !== 'in') continue
    const g = m.get(e.description) ?? { count: 0, total: 0 }
    g.count += 1
    g.total += e.amount
    m.set(e.description, g)
  }
  return m
}
/** conferência: quantas lavagens de cada tipo foram lançadas neste caixa */
function WashBreakdown({ r, title = 'Lavagens por tipo' }: { r: CashRegister; title?: string }) {
  const washes = useWashes()
  const counts = washCounts(r)
  const rows = washes.map((w) => ({ name: w.name, ...(counts.get(w.name) ?? { count: 0, total: 0 }) })).filter((x) => x.count > 0)
  if (!rows.length) return null
  return (
    <div className="rounded-2xl border border-line bg-ink/40 p-3">
      <p className="mb-1.5 text-[12.5px] font-medium text-muted">{title}</p>
      {rows.map((x) => (
        <div key={x.name} className="flex items-center justify-between gap-3 py-1 text-sm">
          <span className="min-w-0 truncate">
            {x.name} <span className="text-muted">({money(x.total / x.count)})</span>
          </span>
          <span className="shrink-0 font-semibold tabular-nums">
            <b className="text-gold-300">{plural(x.count)}</b> <span className="font-normal text-muted">· {money(x.total)}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

const plural = (n: number) => `${n} lavagem${n === 1 ? '' : 'ns'}`

const fmtDT = (iso?: string) => (iso ? `${fmtDate(iso.slice(0, 10))} ${new Date(iso).toTimeString().slice(0, 5)}` : '')

/** Planilha Excel (.xlsx) com duas abas: Resumo e Lançamentos */
function exportRegister(r: CashRegister, washNames: string[]) {
  const exp = cashExpected(r)
  const b = (v: string | number) => ({ v, bold: true })
  const qty = (v: number, bold = false): Cell => ({ v, plain: true, bold })
  // lavagens que entraram: agrupa as entradas pelo nome da lavagem (tabela atual + padrão)
  const names = [...new Set([...washNames, ...DEFAULT_LAVAGENS.map((w) => w.name)])]
  const ins = r.entries.filter((e) => e.type === 'in')
  const washEntries = ins.filter((e) => names.includes(e.description))
  const otherIns = ins.filter((e) => !names.includes(e.description))
  const sum = (list: CashEntry[], m?: CashMethod) => list.filter((e) => !m || methodOf(e) === m).reduce((s, e) => s + e.amount, 0)
  const line = (label: string, list: CashEntry[]): Cell[] => [label, qty(list.length), sum(list, 'Dinheiro'), sum(list, 'Cartão'), sum(list, 'Pix'), sum(list)]
  const washLines = names.map((n) => line(n, washEntries.filter((e) => e.description === n))).filter((l) => (l[1] as { v: number }).v > 0)
  const lavagens: Cell[][] = [
    ['Lavagem', 'Qtd', 'Dinheiro', 'Cartão', 'Pix', 'Total'].map((h) => b(h)),
    ...washLines,
    ...(otherIns.length ? [line('Outras entradas', otherIns)] : []),
    [b('TOTAL DE LAVAGENS'), qty(washEntries.length, true), b(sum(washEntries, 'Dinheiro')), b(sum(washEntries, 'Cartão')), b(sum(washEntries, 'Pix')), b(sum(washEntries))],
  ]
  const resumo: Cell[][] = [
    [b('Caixa'), r.name],
    [b('Tipo'), r.kind === 'controle' ? 'Controle' : 'Turno'],
    [b('Aberto em'), fmtDT(r.openedAt)],
    [b('Fechado em'), fmtDT(r.closedAt)],
    [b('Valor inicial'), r.openingBalance],
    [b('Lavagens realizadas'), qty(washEntries.length)],
    [b('Faturamento das lavagens'), sum(washEntries)],
    [],
    [b('Por forma de pagamento')],
    ...METHODS.map((m): Cell[] => [m, byMethod(r, m) + (m === 'Dinheiro' ? r.openingBalance : 0)]),
    [b('Saldo total'), b(balance(r))],
    [b('Dinheiro esperado na gaveta'), exp],
    ...(r.countedAmount !== undefined ? ([[b('Dinheiro contado'), r.countedAmount], [b('Diferença'), r.countedAmount - exp]] as Cell[][]) : []),
    ...(r.notes ? ([[b('Observações'), r.notes]] as Cell[][]) : []),
  ]
  const lanc: Cell[][] = [
    ['Data', 'Hora', 'Tipo', 'Descrição', 'Forma', 'Valor'].map((h) => b(h)),
    ...[...r.entries].reverse().map((e): Cell[] => [fmtDate(e.date), e.time, e.type === 'in' ? 'Entrada' : 'Saída', e.description, methodOf(e), signed(e)]),
  ]
  const slug = r.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'caixa'
  downloadXlsx(`caixa-${slug}-${todayISO()}.xlsx`, [
    { name: 'Lavagens', rows: lavagens, widths: [22, 8, 14, 14, 14, 14] },
    { name: 'Lançamentos', rows: lanc, widths: [12, 8, 10, 32, 12, 14] },
    { name: 'Resumo', rows: resumo, widths: [32, 22] },
  ])
  toast('Planilha Excel baixada')
}

function MethodChips({ value, onChange }: { value: CashMethod; onChange: (m: CashMethod) => void }) {
  return <Chips value={value} onChange={onChange} options={METHODS.map((m) => ({ value: m, label: m }))} />
}

const DEFAULT_LAVAGENS = [
  { name: 'Lavagem N1', price: 23 },
  { name: 'Lavagem N2', price: 28 },
  { name: 'Lavagem N3', price: 33 },
  { name: 'Lavagem N4', price: 38 },
  { name: 'Lavagem N5', price: 38 },
  { name: 'Lavagem N6', price: 50 },
  { name: 'Lavagem N7', price: 70 },
  { name: 'Lavagem N8', price: 80 },
  { name: 'Lavagem N9', price: 90 },
  { name: 'Lavagem N10', price: 100 },
]
const useWashes = () => useDB((s) => s.settings.washPrices) ?? DEFAULT_LAVAGENS

function WashGrid({ onPick, counts }: { onPick: (name: string, price: number) => void; counts?: Map<string, { count: number; total: number }> }) {
  const washes = useWashes()
  return (
    <div className="grid grid-cols-2 gap-2">
      {washes.map((l) => (
        <button
          key={l.name}
          onClick={() => onPick(l.name, l.price)}
          className="relative flex items-center gap-2.5 rounded-xl border border-gold-500/60 bg-black/40 px-3 py-2.5 text-left transition active:scale-95 active:bg-gold-500/15"
        >
          {(counts?.get(l.name)?.count ?? 0) > 0 && (
            <span className="absolute -right-1.5 -top-1.5 grid min-w-[24px] place-items-center rounded-full bg-gold-400 px-1.5 text-[12px] font-bold leading-6 text-black shadow">
              ×{counts?.get(l.name)?.count}
            </span>
          )}
          <Car size={26} className="shrink-0 text-fg" />
          <span className="min-w-0">
            <span className="block truncate text-[12.5px] font-medium">{l.name}</span>
            <span className="block font-display text-[17px] font-bold tabular-nums text-gold-400">{money(l.price)}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

const num = (v: string) => Number(v.replace(',', '.')) || 0

export default function Caixa() {
  const registers = useDB((s) => s.cashRegisters)
  const upsert = useDB((s) => s.upsert)
  const remove = useDB((s) => s.remove)
  const [tab, setTab] = useState<'abertos' | 'fechados'>('abertos')
  const [creating, setCreating] = useState(false)
  const [openId, setOpenId] = useState<string>()
  const [targetId, setTargetId] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [method, setMethod] = useState<CashMethod>('Dinheiro')
  const washNamesMain = useWashes().map((w) => w.name)
  const current = registers.find((r) => r.id === openId)

  const list = registers
    .filter((r) => (tab === 'abertos' ? r.status === 'aberto' : r.status === 'fechado'))
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt))
  const openCount = registers.filter((r) => r.status === 'aberto').length
  const openRegs = registers.filter((r) => r.status === 'aberto').sort((a, b) => b.openedAt.localeCompare(a.openedAt))
  const target = openRegs.find((r) => r.id === targetId) ?? openRegs[0]
  const quickLaunch = (name: string, price: number) => {
    if (!target) return
    const e: CashEntry = { id: uid(), type: 'in', description: name, amount: price, method, date: todayISO(), time: nowTime() }
    upsert('cashRegisters', { ...target, entries: [e, ...target.entries] })
    toast(`${name} — ${money(price)} (${method})`)
  }

  const create = (name: string, kind: CashRegister['kind'], opening: number) => {
    const r: CashRegister = {
      id: uid(),
      name: name.trim() || (kind === 'controle' ? 'Caixa de controle' : `Caixa ${fmtDate(todayISO())}`),
      kind,
      openingBalance: opening,
      entries: [],
      status: 'aberto',
      openedAt: new Date().toISOString(),
    }
    upsert('cashRegisters', r)
    setCreating(false)
    setOpenId(r.id)
    toast('Caixa aberto')
  }

  return (
    <div>
      <PageHeader
        title="Caixa"
        subtitle="Caixas independentes para outros controles"
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
            Novo caixa
          </Button>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3">
        <Stat label="Caixas abertos" value={String(openCount)} tone="gold" />
        <Stat
          label="Saldo nos abertos"
          value={money(registers.filter((r) => r.status === 'aberto').reduce((s, r) => s + balance(r), 0))}
          tone="green"
        />
      </div>
      {target ? (
        <div className="card mb-4 space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">Lançar lavagem</p>
            <div className="flex items-center gap-3">
              <span className="text-sm tabular-nums text-gold-300">{money(balance(target))}</span>
              <Button size="sm" icon={Pencil} onClick={() => setEditing(true)}>
                Editar
              </Button>
            </div>
          </div>
          {openRegs.length > 1 && (
            <Chips value={target.id} onChange={setTargetId} options={openRegs.map((r) => ({ value: r.id, label: r.name }))} />
          )}
          {openRegs.length === 1 && <p className="-mt-2 text-xs text-muted">No caixa: {target.name}</p>}
          <div className="flex items-center justify-between rounded-xl border border-gold-500/40 bg-gold-500/10 px-3 py-2.5">
            <span className="text-[13px] text-gold-200">Lavagens lançadas: <b>{washStats(target, washNamesMain).count}</b></span>
            <span className="font-display text-lg font-bold tabular-nums text-gold-400">{money(washStats(target, washNamesMain).total)}</span>
          </div>
          <WashBreakdown r={target} />
          <MethodChips value={method} onChange={setMethod} />
          <WashGrid onPick={quickLaunch} counts={washCounts(target)} />
        </div>
      ) : null}
      <div className="mb-4">
        <Chips
          value={tab}
          onChange={setTab}
          options={[
            { value: 'abertos', label: 'Abertos', count: openCount },
            { value: 'fechados', label: 'Fechados', count: registers.length - openCount },
          ]}
        />
      </div>

      {list.length === 0 ? (
        <Card>
          <Empty
            icon={Wallet}
            title={tab === 'abertos' ? 'Nenhum caixa aberto' : 'Nenhum caixa fechado'}
            text="Abra um caixa por turno ou crie um caixa de controle permanente."
            action={
              tab === 'abertos' && (
                <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>
                  Novo caixa
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="space-y-2.5">
          {list.map((r) => (
            <button key={r.id} onClick={() => setOpenId(r.id)} className="card flex w-full items-center gap-3 p-4 text-left active:scale-[0.99]">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gold-500/10 text-gold-400">
                <Wallet size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{r.name}</p>
                <p className="text-xs text-muted">
                  Aberto em {fmtDate(r.openedAt.slice(0, 10))} · {plural(washStats(r, washNamesMain).count)} · {money(washStats(r, washNamesMain).total)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-display font-semibold tabular-nums">{money(balance(r))}</p>
                <Badge tone={r.kind === 'controle' ? 'violet' : 'blue'}>{r.kind === 'controle' ? 'Controle' : 'Turno'}</Badge>
              </div>
            </button>
          ))}
        </div>
      )}

      <EditWashes open={editing} onClose={() => setEditing(false)} />
      <NewRegister open={creating} onClose={() => setCreating(false)} onCreate={create} />

      {current && (
        <RegisterSheet
          r={current}
          onClose={() => setOpenId(undefined)}
          onSave={(r) => upsert('cashRegisters', r)}
          onDelete={async () => {
            const ok = await confirmDialog({ title: 'Excluir este caixa?', message: 'Todos os lançamentos dele serão apagados.', confirmLabel: 'Excluir' })
            if (ok) {
              remove('cashRegisters', current.id)
              setOpenId(undefined)
            }
          }}
        />
      )}
    </div>
  )
}

function EditWashes({ open, onClose }: { open: boolean; onClose: () => void }) {
  const saved = useWashes()
  const updateSettings = useDB((s) => s.updateSettings)
  const [rows, setRows] = useState<{ name: string; price: string }[]>([])
  const [wasOpen, setWasOpen] = useState(false)
  if (open && !wasOpen) {
    setWasOpen(true)
    setRows(saved.map((w) => ({ name: w.name, price: String(w.price).replace('.', ',') })))
  }
  if (!open && wasOpen) setWasOpen(false)
  const set = (i: number, k: 'name' | 'price', v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)))
  const save = () => {
    const list = rows.map((r, i) => ({ name: r.name.trim() || `Lavagem ${i + 1}`, price: Math.max(0, num(r.price)) }))
    updateSettings({ washPrices: list })
    toast('Valores atualizados')
    onClose()
  }
  const reset = () => setRows(DEFAULT_LAVAGENS.map((w) => ({ name: w.name, price: String(w.price) })))
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Editar lavagens"
      subtitle="Altere o nome ou o valor de cada botão"
      footer={
        <>
          <Button onClick={reset}>Padrão</Button>
          <Button variant="primary" onClick={save}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="space-y-2.5">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_120px] gap-2">
            <Input value={r.name} onChange={(e) => set(i, 'name', e.target.value)} aria-label={`Nome ${i + 1}`} />
            <Input value={r.price} onChange={(e) => set(i, 'price', e.target.value)} inputMode="decimal" aria-label={`Valor ${i + 1}`} />
          </div>
        ))}
      </div>
    </Sheet>
  )
}

function NewRegister({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (n: string, k: CashRegister['kind'], o: number) => void }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<CashRegister['kind']>('turno')
  const [opening, setOpening] = useState('')
  const [showOpening, setShowOpening] = useState(false)
  const submit = () => {
    onCreate(name, kind, num(opening))
    setName('')
    setOpening('')
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Novo caixa"
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={submit}>
            Abrir caixa
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Chips
          value={kind}
          onChange={setKind}
          options={[
            { value: 'turno', label: 'Por turno' },
            { value: 'controle', label: 'Controle' },
          ]}
        />
        <p className="text-[13px] text-muted">
          {kind === 'turno' ? 'Abre com valor inicial e fecha com conferência do dinheiro contado.' : 'Caixa permanente para outros controles. Não precisa fechar.'}
        </p>
        <Field label="Nome (opcional)">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'controle' ? 'Ex.: Gastos da loja' : 'Ex.: Turno manhã'} />
        </Field>
        {showOpening ? (
          <Field label="Valor inicial (R$)">
            <Input value={opening} onChange={(e) => setOpening(e.target.value)} inputMode="decimal" placeholder="0,00" />
          </Field>
        ) : (
          <button onClick={() => setShowOpening(true)} className="text-[13px] text-muted underline">
            Informar valor inicial (opcional)
          </button>
        )}
      </div>
    </Sheet>
  )
}

function RegisterSheet({ r, onClose, onSave, onDelete }: { r: CashRegister; onClose: () => void; onSave: (r: CashRegister) => void; onDelete: () => void }) {
  const [type, setType] = useState<CashEntry['type']>('in')
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const [counted, setCounted] = useState('')
  const [notes, setNotes] = useState(r.notes ?? '')
  const [closing, setClosing] = useState(false)
  const [manual, setManual] = useState(false)
  const [method, setMethod] = useState<CashMethod>('Dinheiro')
  const [editEntry, setEditEntry] = useState<CashEntry>()
  const washes = useWashes()
  const isOpen = r.status === 'aberto'
  const total = balance(r)
  const expected = cashExpected(r)
  const wash = washStats(r, washes.map((w) => w.name))

  const add = () => {
    const v = num(amount)
    if (v <= 0) return toast('Informe um valor', 'error')
    const e: CashEntry = { id: uid(), type, description: desc.trim() || (type === 'in' ? 'Entrada' : 'Saída'), amount: v, method, date: todayISO(), time: nowTime() }
    onSave({ ...r, entries: [e, ...r.entries] })
    setDesc('')
    setAmount('')
  }
  const quick = (name: string, price: number) => {
    const e: CashEntry = { id: uid(), type: 'in', description: name, amount: price, method, date: todayISO(), time: nowTime() }
    onSave({ ...r, entries: [e, ...r.entries] })
    toast(`${name} — ${money(price)} (${method})`)
  }
  const removeEntry = (id: string) => onSave({ ...r, entries: r.entries.filter((e) => e.id !== id) })
  const close = () => {
    const c = counted === '' ? expected : num(counted)
    onSave({ ...r, status: 'fechado', closedAt: new Date().toISOString(), countedAmount: c, notes })
    toast('Caixa fechado')
    onClose()
  }
  const reopen = () => onSave({ ...r, status: 'aberto', closedAt: undefined, countedAmount: undefined })

  return (
    <Sheet
      open
      onClose={onClose}
      title={r.name}
      subtitle={r.kind === 'controle' ? 'Caixa de controle' : `Aberto em ${fmtDate(r.openedAt.slice(0, 10))}`}
      footer={
        isOpen ? (
          r.kind === 'turno' ? (
            closing ? (
              <>
                <Button onClick={() => setClosing(false)}>Voltar</Button>
                <Button variant="primary" icon={Lock} onClick={close}>
                  Confirmar fechamento
                </Button>
              </>
            ) : (
              <>
                <Button variant="danger" icon={Trash2} onClick={onDelete}>
                  Excluir
                </Button>
                <Button variant="primary" icon={Lock} onClick={() => setClosing(true)}>
                  Fechar caixa
                </Button>
              </>
            )
          ) : (
            <Button variant="danger" icon={Trash2} onClick={onDelete}>
              Excluir caixa
            </Button>
          )
        ) : (
          <>
            <Button variant="danger" icon={Trash2} onClick={onDelete}>
              Excluir
            </Button>
            <Button icon={Unlock} onClick={reopen}>
              Reabrir
            </Button>
          </>
        )
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-3">
        <Stat label="Valor inicial" value={money(r.openingBalance)} />
        <Stat label="Saldo atual" value={money(total)} tone="gold" />
        <div className="col-span-2">
          <Stat label={`Soma das lavagens (${plural(wash.count)})`} value={money(wash.total)} tone="green" />
        </div>
      </div>
      {wash.count > 0 && (
        <div className="mb-4">
          <WashBreakdown r={r} title={closing ? 'Confira ao fechar — lavagens por tipo' : 'Lavagens por tipo'} />
        </div>
      )}
      <div className="mb-4 grid grid-cols-3 gap-2 text-center">
        {METHODS.map((m) => (
          <div key={m} className="rounded-xl border border-line bg-ink/40 px-2 py-2">
            <p className="text-[11.5px] text-muted">{m}</p>
            <p className="text-[13.5px] font-semibold tabular-nums">{money(byMethod(r, m) + (m === 'Dinheiro' ? r.openingBalance : 0))}</p>
          </div>
        ))}
      </div>

      {!isOpen && (
        <div className="mb-4 rounded-2xl border border-line bg-ink/40 p-4 text-sm">
          <p>Contado no fechamento: <b>{money(r.countedAmount ?? expected)}</b></p>
          <p className={(r.countedAmount ?? expected) - expected === 0 ? 'text-green-300' : 'text-red-300'}>
            Diferença: {money((r.countedAmount ?? expected) - expected)}
          </p>
          {r.notes && <p className="mt-2 text-muted">{r.notes}</p>}
        </div>
      )}

      {isOpen && closing && (
        <div className="mb-4 space-y-3">
          <p className="text-sm text-muted">Dinheiro esperado na gaveta: <b className="text-fg">{money(expected)}</b></p>
          <Field label="Valor contado (R$)">
            <Input value={counted} onChange={(e) => setCounted(e.target.value)} inputMode="decimal" placeholder={String(expected).replace('.', ',')} />
          </Field>
          <Field label="Observações">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      )}

      {isOpen && !closing && (
        <div className="mb-4 space-y-3 rounded-2xl border border-line bg-ink/40 p-4">
          <MethodChips value={method} onChange={setMethod} />
          <Chips
            value={type}
            onChange={setType}
            options={[
              { value: 'in', label: 'Entrada' },
              { value: 'out', label: 'Saída' },
            ]}
          />
          {type === 'in' && (
            <WashGrid onPick={quick} counts={washCounts(r)} />
          )}
          {type === 'in' && !manual ? (
            <button onClick={() => setManual(true)} className="w-full pt-1 text-center text-[13px] text-muted underline">
              Outro valor
            </button>
          ) : (
            <>
              <Field label="Descrição">
                <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={type === 'in' ? 'Ex.: Suprimento, venda avulsa' : 'Ex.: Sangria, compra de produto'} />
              </Field>
              <Field label="Valor (R$)">
                <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0,00" />
              </Field>
              <Button variant="primary" icon={Plus} className="w-full" onClick={add}>
                Lançar
              </Button>
            </>
          )}
        </div>
      )}

      <p className="mb-2 text-[12.5px] font-medium text-muted">Lançamentos</p>
      {r.entries.length === 0 ? (
        <p className="py-4 text-center text-sm text-subtle">Nenhum lançamento ainda.</p>
      ) : (
        <ul className="divide-y divide-line">
          {r.entries.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2.5">
              {e.type === 'in' ? <ArrowUpCircle size={20} className="text-green-400" /> : <ArrowDownCircle size={20} className="text-red-400" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{e.description}</p>
                <p className="text-xs text-muted">{fmtDate(e.date)} · {e.time} · {methodOf(e)}</p>
              </div>
              <span className={`font-semibold tabular-nums ${e.type === 'in' ? 'text-green-300' : 'text-red-300'}`}>
                {e.type === 'in' ? '+' : '−'} {money(e.amount)}
              </span>
              {isOpen && (
                <button onClick={() => setEditEntry(e)} aria-label="Editar lançamento" className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-white/5">
                  <Pencil size={16} />
                </button>
              )}
              {isOpen && (
                <button onClick={() => removeEntry(e.id)} aria-label="Excluir lançamento" className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-white/5">
                  <Trash2 size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Button icon={Download} className="mt-4 w-full" onClick={() => exportRegister(r, washes.map((w) => w.name))}>
        Baixar planilha (Excel)
      </Button>
      {editEntry && (
        <EditEntry
          e={editEntry}
          onClose={() => setEditEntry(undefined)}
          onSave={(n) => {
            onSave({ ...r, entries: r.entries.map((x) => (x.id === n.id ? n : x)) })
            setEditEntry(undefined)
            toast('Lançamento atualizado')
          }}
        />
      )}
    </Sheet>
  )
}

function EditEntry({ e, onClose, onSave }: { e: CashEntry; onClose: () => void; onSave: (e: CashEntry) => void }) {
  const [desc, setDesc] = useState(e.description)
  const [amount, setAmount] = useState(String(e.amount).replace('.', ','))
  const [method, setMethod] = useState<CashMethod>(methodOf(e))
  const save = () => {
    const v = num(amount)
    if (v <= 0) return toast('Informe um valor', 'error')
    onSave({ ...e, description: desc.trim() || e.description, amount: v, method })
  }
  return (
    <Sheet
      open
      onClose={onClose}
      title="Editar lançamento"
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <MethodChips value={method} onChange={setMethod} />
        <Field label="Descrição">
          <Input value={desc} onChange={(ev) => setDesc(ev.target.value)} />
        </Field>
        <Field label="Valor (R$)">
          <Input value={amount} onChange={(ev) => setAmount(ev.target.value)} inputMode="decimal" />
        </Field>
      </div>
    </Sheet>
  )
}
