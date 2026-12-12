import type { Session } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { AppError } from './api-error.ts'
import { ExportService } from './export.service.ts'
import type { TypedSupabaseClient } from './supabase.ts'

const sheets = [{ title: 'Movimenti' as const, rows: [['Data', 'Importo'], ['2026-01-02', -12.5]] }]

function clientWith(session: Partial<Session> | null, error: unknown = null): () => TypedSupabaseClient {
  return () => ({ auth: { getSession: async () => ({ data: { session }, error }) } }) as unknown as TypedSupabaseClient
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('ExportService.exportYear', () => {
  it('fa il POST con il token della sessione e il corpo {year, sheets}', async () => {
    const fetchFn = vi.fn(async () => json({ ok: true, name: 'Budget Planner 2026', url: 'https://docs.google.com/x', sheets: 1 }))
    const result = await new ExportService(clientWith({ access_token: 'tok' }), fetchFn).exportYear(2026, sheets)
    expect(result).toEqual({ name: 'Budget Planner 2026', url: 'https://docs.google.com/x' })
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/export')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok')
    expect(JSON.parse(init.body as string)).toEqual({ year: 2026, sheets })
  })

  it('senza sessione dà un errore chiaro e non chiama il server', async () => {
    const fetchFn = vi.fn()
    await expect(new ExportService(clientWith(null), fetchFn).exportYear(2026, sheets)).rejects.toMatchObject({
      name: 'AppError',
      kind: 'forbidden',
      message: 'Sessione scaduta: accedi di nuovo e riprova.',
    })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('mostra così com\'è il messaggio d\'errore del server', async () => {
    const fetchFn = vi.fn(async () => json({ error: 'Il foglio «Budget Planner 2026» non esiste.' }, 404))
    const error = await new ExportService(clientWith({ access_token: 't' }), fetchFn).exportYear(2026, sheets).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AppError)
    expect(error).toMatchObject({ kind: 'not_found', code: '404', message: 'Il foglio «Budget Planner 2026» non esiste.' })
  })

  it('classifica 401 come accesso negato e 500 come errore generico, con il messaggio del server', async () => {
    const service = (status: number) => new ExportService(clientWith({ access_token: 't' }), async () => json({ error: 'Messaggio' }, status))
    await expect(service(401).exportYear(2026, sheets)).rejects.toMatchObject({ kind: 'forbidden', message: 'Messaggio' })
    await expect(service(500).exportYear(2026, sheets)).rejects.toMatchObject({ kind: 'unknown', message: 'Messaggio' })
  })

  it('se la risposta non è JSON dà un messaggio generico in italiano', async () => {
    const fetchFn = vi.fn(async () => new Response('<html>Not found</html>', { status: 404 }))
    await expect(new ExportService(clientWith({ access_token: 't' }), fetchFn).exportYear(2026, sheets)).rejects.toMatchObject({
      message: 'Il servizio di export non ha risposto come previsto. Riprova più tardi.',
    })
  })

  it('se la risposta di successo non ha nome e indirizzo è un errore', async () => {
    const fetchFn = vi.fn(async () => json({ ok: true }))
    await expect(new ExportService(clientWith({ access_token: 't' }), fetchFn).exportYear(2026, sheets)).rejects.toBeInstanceOf(AppError)
  })

  it('senza rete dà l\'errore di connessione', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(new ExportService(clientWith({ access_token: 't' }), fetchFn).exportYear(2026, sheets)).rejects.toMatchObject({ kind: 'network' })
  })
})
