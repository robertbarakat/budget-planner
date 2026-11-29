import { BaseService } from './base-service.ts'
import { getSupabase, type TypedSupabaseClient } from './supabase.ts'

/** Area "analisi IA": le analisi mensili scritte dalla routine (tabella `insights`, una riga per mese analizzato). */
export class InsightsService {
  readonly insights: BaseService<'insights'>

  constructor(getClient: () => TypedSupabaseClient = getSupabase) {
    this.insights = new BaseService('insights', getClient)
  }

  /** Tutte le analisi, dal mese più recente al più vecchio. */
  listAll() {
    return this.insights.list({ orderBy: [{ column: 'month', ascending: false }] })
  }
}

export const insightsService = new InsightsService()
