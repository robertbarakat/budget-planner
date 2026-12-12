import { BaseService } from './base-service.ts'
import { AppError } from './api-error.ts'
import { getSupabase, type TypedSupabaseClient } from './supabase.ts'
import type { ExportSheet } from '../lib/export-tables.ts'

/** Foglio Google aggiornato dall'export. */
export interface ExportResult {
  name: string
  url: string
}

type FetchFn = (input: string, init: RequestInit) => Promise<Response>

const GENERIC_RESPONSE = 'Il servizio di export non ha risposto come previsto. Riprova più tardi.'

/** Area "export": invia le tabelle di un anno a `/api/export`, che le scrive nel foglio Google dell'anno. */
export class ExportService {
  private readonly getClient: () => TypedSupabaseClient
  private readonly fetchFn: FetchFn

  constructor(getClient: () => TypedSupabaseClient = getSupabase, fetchFn: FetchFn = (input, init) => fetch(input, init)) {
    this.getClient = getClient
    this.fetchFn = fetchFn
  }

  /** Scrive le schede nel foglio `Budget Planner <anno>`; usa il token della sessione dell'utente. */
  async exportYear(year: number, sheets: readonly ExportSheet[]): Promise<ExportResult> {
    const { data, error } = await this.getClient().auth.getSession()
    const token = data.session?.access_token
    if (error || !token) {
      throw new AppError('forbidden', 'no_session', error, 'Sessione scaduta: accedi di nuovo e riprova.')
    }

    let response: Response
    try {
      response = await this.fetchFn('/api/export', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, sheets }),
      })
    } catch (cause) {
      throw new AppError('network', null, cause)
    }

    let body: unknown
    try {
      body = await response.json()
    } catch (cause) {
      throw new AppError('unknown', String(response.status), cause, GENERIC_RESPONSE)
    }
    const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}

    if (!response.ok) {
      const message = typeof record.error === 'string' && record.error !== '' ? record.error : GENERIC_RESPONSE
      const kind = response.status === 401 || response.status === 403 ? 'forbidden' : response.status === 404 ? 'not_found' : 'unknown'
      throw new AppError(kind, String(response.status), body, message)
    }
    if (typeof record.name !== 'string' || typeof record.url !== 'string') {
      throw new AppError('unknown', String(response.status), body, GENERIC_RESPONSE)
    }
    return { name: record.name, url: record.url }
  }

  /** Primo anno con budget o movimenti (per l'elenco degli anni esportabili), o `null` se non c'è nulla. */
  async firstDataYear(): Promise<number | null> {
    const [dates, entryYears] = await Promise.all([
      new BaseService('transactions', this.getClient).listColumn('transaction_date'),
      new BaseService('budget_entries', this.getClient).listColumn('year'),
    ])
    const years = [...dates.map((d) => Number(d.transaction_date.slice(0, 4))), ...entryYears.map((e) => e.year)]
    return years.length === 0 ? null : Math.min(...years)
  }
}

export const exportService = new ExportService()
