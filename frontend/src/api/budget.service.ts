import { BaseService, type RowOf } from './base-service.ts'
import { getSupabase, type TypedSupabaseClient } from './supabase.ts'
import { toRuleError } from './api-error.ts'

/** Previsione di incasso aperta da spostare chiudendo un mese. */
export interface ForecastMove {
  id: number
  year: number
  month: number
}

export interface BudgetEntryFilters {
  year?: number
  month?: number
  budgetItemId?: number
  source?: RowOf<'budget_entries'>['source']
}

/** Area "budget": righe di budget (previsto) e mesi chiusi. */
export class BudgetService {
  readonly entries: BaseService<'budget_entries'>
  readonly closedMonths: BaseService<'closed_months'>
  private readonly getClient: () => TypedSupabaseClient

  constructor(getClient: () => TypedSupabaseClient = getSupabase) {
    this.getClient = getClient
    this.entries = new BaseService('budget_entries', getClient)
    this.closedMonths = new BaseService('closed_months', getClient)
  }

  /** Righe di budget filtrate per anno, mese, voce e origine, in ordine di anno e mese. */
  listEntries(filters: BudgetEntryFilters = {}) {
    const where: Partial<RowOf<'budget_entries'>> = {}
    if (filters.year !== undefined) where.year = filters.year
    if (filters.month !== undefined) where.month = filters.month
    if (filters.budgetItemId !== undefined) where.budget_item_id = filters.budgetItemId
    if (filters.source !== undefined) where.source = filters.source
    return this.entries.list({ where, orderBy: [{ column: 'year' }, { column: 'month' }, { column: 'id' }] })
  }

  /**
   * Imposta l'importo manuale di una cella (voce + anno + mese). Le righe con altra origine non si toccano.
   * `null` elimina le righe manuali; con più righe manuali ne resta una sola con l'importo indicato.
   */
  async setManualAmount(budgetItemId: number, year: number, month: number, amount: number | null, categoryId: number | null = null): Promise<void> {
    // Una sola riga manuale per cella: della voce (senza categoria) o di una sua categoria.
    const manual = (await this.listEntries({ year, month, budgetItemId, source: 'manual' })).filter((row) => (row.category_id ?? null) === categoryId)
    if (amount === null) {
      await Promise.all(manual.map((row) => this.entries.remove(row.id)))
      return
    }
    const [first, ...extra] = manual
    if (!first) {
      await this.entries.create({ budget_item_id: budgetItemId, year, month, amount, source: 'manual', category_id: categoryId })
    } else if (first.amount !== amount) {
      await this.entries.update(first.id, { amount })
    }
    await Promise.all(extra.map((row) => this.entries.remove(row.id)))
  }

  /** Mesi chiusi, opzionalmente di un solo anno. */
  listClosedMonths(year?: number) {
    return this.closedMonths.list({
      where: year === undefined ? {} : { year },
      orderBy: [{ column: 'year' }, { column: 'month' }],
    })
  }

  /** Chiude un mese (da qui le viste mostrano il reale). Se è già chiuso non fa nulla e restituisce la riga esistente. */
  async closeMonth(year: number, month: number) {
    const [existing] = await this.closedMonths.list({ where: { year, month } })
    return existing ?? (await this.closedMonths.create({ year, month }))
  }

  /** Chiude il mese e sposta le previsioni di incasso indicate, in un'unica transazione (prima chiude, poi sposta). */
  async closeMonthAndMove(year: number, month: number, moves: readonly ForecastMove[]): Promise<void> {
    const { error } = await this.getClient().rpc('close_month_and_move', { p_year: year, p_month: month, p_moves: moves.map((m) => ({ ...m })) })
    if (error) throw toRuleError(error)
  }

  /** Riapre un mese chiuso. Se non era chiuso non fa nulla. */
  async reopenMonth(year: number, month: number): Promise<void> {
    const [existing] = await this.closedMonths.list({ where: { year, month } })
    if (existing) await this.closedMonths.remove(existing.id)
  }
}

export const budgetService = new BudgetService()
