export type LoadStatus = 'loading' | 'offline' | 'error' | 'ready'

/** Il minimo che serve di una query di React Query. */
export interface QueryLike {
  data: unknown
  isError: boolean
  fetchStatus: 'fetching' | 'paused' | 'idle'
}

/**
 * Stato comune di più letture (query o stati già calcolati). Chi ha già i dati è pronto, anche se la rilettura
 * fallisce (l'errore arriva dalla snackbar); senza dati e senza rete non si resta su «Caricamento…».
 */
export function loadStatus(...sources: readonly (QueryLike | LoadStatus)[]): LoadStatus {
  const states = sources.map((source): LoadStatus => {
    if (typeof source === 'string') return source
    if (source.data !== undefined) return 'ready'
    if (source.isError) return 'error'
    return source.fetchStatus === 'paused' ? 'offline' : 'loading'
  })
  return (['error', 'offline', 'loading'] as const).find((state) => states.includes(state)) ?? 'ready'
}
