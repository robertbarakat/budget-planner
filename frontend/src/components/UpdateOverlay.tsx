import { useEffect, useState } from 'react'
import { onUpdating } from '../lib/register-sw.ts'
import './UpdateOverlay.css'

/** Schermata con il caricamento mentre la nuova versione si installa e l'app si ricarica da sola. */
export default function UpdateOverlay() {
  const [updating, setUpdating] = useState(false)
  useEffect(() => onUpdating(setUpdating), [])
  if (!updating) return null
  return (
    <div className="update-overlay" role="status" aria-live="polite">
      <div className="update-overlay__card">
        <span className="update-overlay__spinner" aria-hidden="true" />
        <strong>Aggiornamento in corso</strong>
        <span className="update-overlay__text">Sto installando la nuova versione e ricarico l'app. Ci vuole un attimo.</span>
      </div>
    </div>
  )
}
