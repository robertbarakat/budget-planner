import type { ReactNode } from 'react'
import './SummaryCard.css'

/** Scheda compatta con etichetta e importo (saldi, totali di ripartizione): su telefono in colonna, da desktop sulla stessa riga. */
export default function SummaryCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="summary-card">
      {label} {children}
    </p>
  )
}
