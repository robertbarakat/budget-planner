import type { LoadStatus } from '../lib/query-status.ts'

/** Il messaggio al posto dei dati che non ci sono: caricamento, offline o errore. */
export default function LoadState({ status, error, className }: { status: LoadStatus; error: string; className?: string }) {
  if (status === 'error') {
    return (
      <p role="alert" className={className}>
        {error}
      </p>
    )
  }
  return (
    <p role="status" className={className}>
      {status === 'offline' ? 'Sei offline: questi dati non sono disponibili.' : 'Caricamento…'}
    </p>
  )
}
