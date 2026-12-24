import { useState } from 'react'
import { useCloseMonth, useReopenMonth } from '../api/budget.queries.ts'
import { monthName } from '../lib/months.ts'
import { transactionCountLabel } from '../lib/month-status.ts'
import Button from './Button.tsx'
import { useSnackbar } from './Snackbar.tsx'
import ConfirmDialog from './ConfirmDialog.tsx'

export interface MonthCloseDialogProps {
  year: number
  month: number
  closed: boolean
  transactionCount: number
}

/** Pulsante "Chiudi mese" / "Riapri mese" con conferma. Gli errori arrivano dalla snackbar. */
export default function MonthCloseDialog({ year, month, closed, transactionCount }: MonthCloseDialogProps) {
  const [open, setOpen] = useState(false)
  const closeMonth = useCloseMonth()
  const reopenMonth = useReopenMonth()
  const { showSuccess } = useSnackbar()
  const label = `${monthName(month)} ${year}`

  async function confirm() {
    if (closed) {
      await reopenMonth.mutateAsync({ year, month })
      showSuccess(`${label} riaperto: le viste tornano al previsto.`)
    } else {
      await closeMonth.mutateAsync({ year, month })
      showSuccess(`${label} chiuso: le viste mostrano il reale.`)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="secondary" aria-label={`${closed ? 'Riapri' : 'Chiudi'} ${label}`}>
          {closed ? 'Riapri mese' : 'Chiudi mese'}
        </Button>
      }
      title={closed ? `Riaprire ${label}?` : `Chiudere ${label}?`}
      description={
        closed
          ? `Le viste torneranno a mostrare il previsto di ${label}. I movimenti restano registrati (${transactionCountLabel(transactionCount)}).`
          : `Da qui le viste mostrano il reale di ${label}: ${transactionCountLabel(transactionCount)} registrati. Puoi riaprire il mese in qualsiasi momento.`
      }
      confirmLabel={closed ? 'Riapri' : 'Chiudi'}
      onConfirm={confirm}
    />
  )
}
