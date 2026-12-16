import type { CashRegister, Transaction } from './types'

/** Lançamento "unificado": o que vem do Financeiro (transações) ou de qualquer Caixa. */
export type LedgerTx = Omit<Transaction, 'method'> & { method?: string; source?: 'caixa' }

/** Transforma as entradas e saídas de todos os Caixas em lançamentos pagos, para os relatórios. O saldo inicial não conta como receita. */
export function cashAsLedger(registers: CashRegister[]): LedgerTx[] {
  return registers.flatMap((r) =>
    r.entries.map(
      (e): LedgerTx => ({
        id: `cx-${r.id}-${e.id}`,
        type: e.type,
        category: 'Caixa',
        description: e.description,
        amount: e.amount,
        date: e.date,
        method: e.method ?? 'Dinheiro',
        status: 'pago',
        source: 'caixa',
      }),
    ),
  )
}

export const mergeLedger = (transactions: Transaction[], registers: CashRegister[]): LedgerTx[] => [...transactions, ...cashAsLedger(registers)]
