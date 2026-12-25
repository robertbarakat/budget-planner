import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toAppError } from '../api/api-error.ts'
import { invalidateAll } from '../api/crud-hooks.ts'
import { queryKeys } from '../api/query-keys.ts'
import { taxService } from '../api/tax.service.ts'
import { planTaxSync } from './tax-sync.ts'

/** Più modifiche ravvicinate fanno un solo ricalcolo. */
const DEBOUNCE_MS = 400
const MAX_ATTEMPTS = 4
/** Dati cambiati dopo la lettura, o due scritture che si sono incrociate: si rilegge e si ricalcola. */
const RETRY_CODES = new Set(['40001', '40P01'])

/**
 * Un ricalcolo completo: lettura unica dal database, calcolo, scrittura in una transazione. Non usa mai i dati già a schermo
 * (possono essere vecchi o a metà): se la lettura fallisce non si scrive niente. Restituisce `true` se ha scritto.
 */
export async function runTaxSync(currentYear: number): Promise<boolean> {
  for (let attempt = 1; ; attempt += 1) {
    const snapshot = await taxService.getSnapshot()
    const plan = planTaxSync(snapshot, currentYear)
    if (plan.isEmpty) return false
    try {
      await taxService.syncTaxes(snapshot.version, plan)
      return true
    } catch (error) {
      if (attempt >= MAX_ATTEMPTS || !RETRY_CODES.has(toAppError(error).code ?? '')) throw error
    }
  }
}

/** Nessuna modifica in corso: durante una serie di salvataggi si aspetta la fine. */
const isBusy = (queryClient: QueryClient) => queryClient.isMutating() > 0

/** Tiene scadenze F24 e budget allineati al calcolo: all'apertura, al ritorno sull'app o della rete e dopo ogni modifica. */
export function useTaxSync(): { failed: boolean; retry: () => Promise<void> } {
  const queryClient = useQueryClient()
  const [failed, setFailed] = useState(false)
  const state = useRef({ running: false, again: false, timer: 0 })

  const run = useCallback(async (): Promise<void> => {
    const s = state.current
    window.clearTimeout(s.timer)
    if (!navigator.onLine) return
    if (s.running) {
      s.again = true
      return
    }
    s.running = true
    try {
      do {
        s.again = false
        if (await runTaxSync(new Date().getFullYear())) await invalidateAll(queryClient, [queryKeys.tax.all, queryKeys.budget.all])
      } while (s.again)
      setFailed(false)
    } catch (error) {
      console.error('Tax sync failed', toAppError(error).code ?? toAppError(error).kind)
      setFailed(true)
    } finally {
      s.running = false
    }
  }, [queryClient])

  useEffect(() => {
    const s = state.current
    const schedule = () => {
      window.clearTimeout(s.timer)
      s.timer = window.setTimeout(() => {
        if (isBusy(queryClient)) schedule()
        else void run()
      }, DEBOUNCE_MS)
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') schedule()
    }
    schedule()
    // Anche dopo un errore: una modifica in più passi può essere arrivata a metà.
    const unsubscribe = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && (event.action.type === 'success' || event.action.type === 'error')) schedule()
    })
    window.addEventListener('online', schedule)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(s.timer)
      unsubscribe()
      window.removeEventListener('online', schedule)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [queryClient, run])

  return { failed, retry: run }
}
