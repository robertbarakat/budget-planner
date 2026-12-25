import type { Json } from 'budget-planner-shared'
import type { PayMovement } from '../lib/f24-pay.ts'
import type { TaxSnapshot, TaxSyncPlan } from '../lib/tax-sync.ts'
import { AppError, toAppError, toRuleError } from './api-error.ts'
import { BaseService, unwrap, type InsertOf, type RowOf } from './base-service.ts'
import { getSupabase, type TypedSupabaseClient } from './supabase.ts'

/** Valori dei parametri di un anno (tutto tranne l'id e l'anno, che è la chiave). */
export type TaxParametersValues = Omit<InsertOf<'tax_parameters'>, 'year'>

/** Riga di capitale di una rateizzazione (importi in euro). */
export interface PlanLineValues {
  taxType: RowOf<'installment_lines'>['tax_type']
  referenceYear: number
  quota: number
  lastNumber: number | null
  /** Capitale intero della riga: se c'è, le rate devono sommare a questo importo. */
  total?: number
}

/** Una rata per riga di capitale (importi in euro). */
export interface PlanRowValues {
  number: number
  dueDate: string
  taxType: RowOf<'installments'>['tax_type']
  referenceYear: number
  principal: number
  interest: number
  /** Interessi scritti a mano (il calcolo non li cambia). */
  interestManual?: boolean
}

export interface SavePlanInput {
  /** `null` = nuova rateizzazione. */
  planId: number | null
  description: string
  lines: readonly PlanLineValues[]
  rows: readonly PlanRowValues[]
}

export interface PayF24Input {
  deadlineIds: readonly number[]
  date: string
  accountId: number
  comment: string
  movements: readonly PayMovement[]
}

/** "Scala": quanto togliere da primo e secondo acconto di un tributo, con i nuovi importi delle scadenze (0 = da togliere). */
export interface ApplyCreditInput {
  year: number
  tax: RowOf<'tax_credits'>['tax']
  first: number
  second: number
  deadlines: readonly { dueDate: string; amount: number }[]
}

/**
 * Area "fiscale": parametri per anno, rateizzazioni con le rate e calendario F24.
 * I calcoli (base imponibile, imposta, acconti, calendario) sono in `shared/`: qui solo lettura e scrittura.
 */
export class TaxService {
  readonly parameters: BaseService<'tax_parameters'>
  readonly installmentPlans: BaseService<'installment_plans'>
  readonly installments: BaseService<'installments'>
  readonly installmentLines: BaseService<'installment_lines'>
  readonly f24Deadlines: BaseService<'f24_deadlines'>
  readonly credits: BaseService<'tax_credits'>
  private readonly getClient: () => TypedSupabaseClient

  constructor(getClient: () => TypedSupabaseClient = getSupabase) {
    this.getClient = getClient
    this.parameters = new BaseService('tax_parameters', getClient)
    this.installmentPlans = new BaseService('installment_plans', getClient)
    this.installments = new BaseService('installments', getClient)
    this.installmentLines = new BaseService('installment_lines', getClient)
    this.f24Deadlines = new BaseService('f24_deadlines', getClient)
    this.credits = new BaseService('tax_credits', getClient)
  }

  /** Credito scritto a mano (`null` = torna al calcolo); quanto già scalato non cambia. */
  async saveCreditAmount(year: number, tax: RowOf<'tax_credits'>['tax'], manualAmount: number | null): Promise<void> {
    unwrap(await this.getClient().from('tax_credits').upsert({ year, tax, manual_amount: manualAmount }, { onConflict: 'year,tax' }))
  }

  /** Modifica di una rata non versata: rata e scadenza F24 si salvano insieme. */
  async editInstallmentRate(rows: readonly { id: number; principal: number; interest: number; interestManual: boolean }[]): Promise<void> {
    const { error } = await this.getClient().rpc('edit_installment_rate', {
      p_rows: rows.map((r) => ({ id: r.id, principal: r.principal, interest: r.interest, interest_manual: r.interestManual })),
    })
    if (error) throw toRuleError(error)
  }

  /** Scala il credito (o annulla, con importi a zero): una sola transazione per credito e scadenze F24. */
  async applyCredit(input: ApplyCreditInput): Promise<void> {
    const { error } = await this.getClient().rpc('apply_tax_credit', {
      p_year: input.year,
      p_tax: input.tax,
      p_first: input.first,
      p_second: input.second,
      p_deadlines: input.deadlines.map((d) => ({ due_date: d.dueDate, amount: d.amount })),
    })
    if (error) throw toRuleError(error)
  }

  /** Parametri fiscali di un anno, o `null` se non sono ancora stati inseriti. */
  async getParametersForYear(year: number): Promise<RowOf<'tax_parameters'> | null> {
    const [row] = await this.parameters.list({ where: { year } })
    return row ?? null
  }

  /** Salva i parametri di un anno: li crea o, se ci sono già, li aggiorna (una riga per anno). */
  async saveParametersForYear(year: number, values: TaxParametersValues) {
    const existing = await this.getParametersForYear(year)
    return existing
      ? this.parameters.update(existing.id, values)
      : this.parameters.create({ ...values, year })
  }

  /**
   * Crea (`planId` null) o ricalcola una rateizzazione, tutto o niente: rate, scadenze F24 e righe di capitale.
   * Le rate già versate le decide il database e non cambiano; l'importo intero rateizzato esce dal calendario.
   */
  async saveInstallmentPlan(input: SavePlanInput): Promise<number> {
    const { data, error } = await this.getClient().rpc('save_installment_plan', {
      p_plan_id: input.planId as number,
      p_description: input.description,
      p_lines: input.lines.map((l) => ({ tax_type: l.taxType, reference_year: l.referenceYear, quota: l.quota, last_number: l.lastNumber, total_amount: l.total ?? null })),
      p_rows: input.rows.map((r) => ({ number: r.number, due_date: r.dueDate, tax_type: r.taxType, reference_year: r.referenceYear, principal: r.principal, interest: r.interest, interest_manual: r.interestManual ?? false })),
    })
    if (error) throw toRuleError(error)
    return data
  }

  /** Annulla una rateizzazione senza rate versate: tornano gli importi interi. */
  async cancelInstallmentPlan(planId: number): Promise<void> {
    const { error } = await this.getClient().rpc('cancel_installment_plan', { p_plan_id: planId })
    if (error) throw toRuleError(error)
  }

  /** "Pago": movimenti dell'F24 e collegamento alle scadenze, tutto o niente. Restituisce i movimenti creati. */
  async payF24(input: PayF24Input): Promise<number> {
    const { data, error } = await this.getClient().rpc('pay_f24', {
      p_deadline_ids: [...input.deadlineIds],
      p_date: input.date,
      p_account_id: input.accountId,
      p_comment: input.comment,
      p_movements: input.movements.map((m) => ({ deadline_id: m.deadlineId, budget_item_id: m.budgetItemId, category_id: m.categoryId, amount: m.amount })),
    })
    if (error) throw toRuleError(error)
    return data
  }

  /** Tutti i dati del calcolo fiscale in una sola lettura coerente. */
  async getSnapshot(): Promise<TaxSnapshot> {
    const { data, error } = await this.getClient().rpc('tax_snapshot')
    if (error) throw toAppError(error)
    return data as unknown as TaxSnapshot
  }

  /** Scrive scadenze F24 e righe di budget delle imposte, tutto o niente; rifiuta (codice 40001) se i dati sono cambiati dalla lettura. */
  async syncTaxes(version: string, plan: TaxSyncPlan): Promise<void> {
    const { error } = await this.getClient().rpc('sync_taxes', {
      p_version: version,
      p_changes: plan.changes as unknown as Json,
      p_years: plan.years,
      p_entries: plan.entries as unknown as Json,
    })
    if (error) throw toRuleError(error)
  }

  /** Rate di una rateizzazione, in ordine di numero. */
  listInstallments(planId: number): Promise<RowOf<'installments'>[]> {
    return this.installments.list({ where: { plan_id: planId }, orderBy: [{ column: 'number' }] })
  }

  /** Scadenze F24 che cadono in un anno solare, in ordine di data. */
  listDeadlinesDueInYear(year: number): Promise<RowOf<'f24_deadlines'>[]> {
    return this.f24Deadlines.list({
      range: { column: 'due_date', from: `${year}-01-01`, to: `${year}-12-31` },
      orderBy: [{ column: 'due_date' }, { column: 'id' }],
    })
  }

  /** Collega una scadenza al versamento reale (un movimento), o scollega con `null`. */
  async linkDeadlineToTransaction(deadlineId: number, transactionId: number | null) {
    try {
      return await this.f24Deadlines.update(deadlineId, { transaction_id: transactionId })
    } catch (error) {
      // Indice unico sul movimento: lo stesso versamento non può chiudere due scadenze.
      if (error instanceof AppError && error.kind === 'duplicate') {
        throw new AppError('duplicate', error.code, error.cause, 'Questo movimento è già collegato a un\'altra scadenza.')
      }
      throw error
    }
  }
}

export const taxService = new TaxService()
