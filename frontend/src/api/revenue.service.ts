import type { Client } from 'budget-planner-shared'
import { toRuleError } from './api-error.ts'
import { BaseService, fetchAllRows, unwrap, type InsertOf, type PagedQuery, type UpdateOf } from './base-service.ts'
import { getSupabase, type TypedSupabaseClient } from './supabase.ts'

/** Dati di "Incassato": data, conto e categoria comuni; ogni previsione ha il suo importo e commento. */
export interface CollectInput {
  date: string
  accountId: number
  categoryId: number
  items: { forecastId: number; amount: number; comment: string | null }[]
}

export interface NewClientInput {
  name: string
  usualDailyRate: number | null
  activeUntil: string | null
}

/** Area "ricavi": schede dei clienti e previsioni di incasso (giorni x tariffa, mese di competenza e di incasso). */
export class RevenueService {
  readonly forecasts: BaseService<'revenue_forecasts'>
  private readonly getClient: () => TypedSupabaseClient

  constructor(getClient: () => TypedSupabaseClient = getSupabase) {
    this.getClient = getClient
    this.forecasts = new BaseService('revenue_forecasts', getClient)
  }

  /** Nuova previsione. `request_id` è la chiave della finestra: ripremere dopo una risposta persa non ne crea una seconda. */
  async addForecast(values: InsertOf<'revenue_forecasts'> & { request_id: string }): Promise<void> {
    const { error } = await this.getClient().from('revenue_forecasts').upsert(values, { onConflict: 'request_id' }).select().single()
    if (error) throw toRuleError(error)
  }

  /** Modifica di una previsione aperta: il database rifiuta mesi chiusi e previsioni incassate. */
  async updateForecast(id: number, values: UpdateOf<'revenue_forecasts'>): Promise<void> {
    const { error } = await this.getClient().from('revenue_forecasts').update(values).eq('id', id).select().single()
    if (error) throw toRuleError(error)
  }

  /** Un movimento di entrata per ogni previsione, agganciato: tutti o nessuno. */
  async collect(input: CollectInput): Promise<void> {
    const { error } = await this.getClient().rpc('collect_revenue', {
      p_date: input.date,
      p_account: input.accountId,
      p_category: input.categoryId,
      p_items: input.items.map((i) => ({ id: i.forecastId, amount: i.amount, comment: i.comment })),
    })
    if (error) throw toRuleError(error)
  }

  /** Aggancia una previsione aperta a un'entrata già registrata. */
  async link(forecastId: number, transactionId: number): Promise<void> {
    const { error } = await this.getClient().rpc('link_revenue_forecast', { p_id: forecastId, p_transaction: transactionId })
    if (error) throw toRuleError(error)
  }

  /** Toglie l'aggancio di un movimento: la sua previsione torna aperta. Il movimento resta. */
  async unlinkTransaction(transactionId: number): Promise<void> {
    const { error } = await this.getClient().from('revenue_forecasts').update({ transaction_id: null }).eq('transaction_id', transactionId)
    if (error) throw toRuleError(error)
  }

  /** Schede anagrafiche (chiave: la voce di budget, non `id`). */
  listClients(): Promise<Client[]> {
    return fetchAllRows(
      () => this.getClient().from('clients').select('*').order('budget_item_id') as unknown as PagedQuery<Client[]>,
      true,
    )
  }

  /** Salva la scheda; la crea se la voce è nata da "Voci e categorie" e non l'aveva ancora. */
  async saveClient(values: InsertOf<'clients'>): Promise<void> {
    unwrap(await this.getClient().from('clients').upsert(values, { onConflict: 'budget_item_id' }))
  }

  /** Nuovo cliente: voce di budget, categoria con lo stesso nome e scheda. Restituisce l'id della voce. */
  async createClient(input: NewClientInput): Promise<number> {
    const { data, error } = await this.getClient().rpc('create_client', {
      p_name: input.name,
      p_usual_daily_rate: input.usualDailyRate ?? undefined,
      p_active_until: input.activeUntil ?? undefined,
    })
    if (error) throw toRuleError(error)
    return data as number
  }
}

export const revenueService = new RevenueService()
