import { useState } from 'react'
import { useClosedMonths, useCloseMonth, useReopenMonth } from '../api/budget.queries.ts'
import { useBudgetItems } from '../api/classification.queries.ts'
import { useOpenForecasts } from '../api/revenue.queries.ts'
import { forecastAmount, fromIndex, monthLabel, openMonths, sortByCollection, toIndex, workMonthOf } from '../lib/collections.ts'
import { formatAmount } from '../lib/format-amount.ts'
import { monthName } from '../lib/months.ts'
import { transactionCountLabel } from '../lib/month-status.ts'
import { loadStatus } from '../lib/query-status.ts'
import Button from './Button.tsx'
import { useSnackbar } from './Snackbar.tsx'
import ConfirmDialog from './ConfirmDialog.tsx'
import Field from './Field.tsx'
import LoadState from './LoadState.tsx'
import './MonthCloseDialog.css'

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
  // Gli incassi ancora aperti del mese si leggono solo a finestra aperta.
  const needed = open && !closed
  const forecasts = useOpenForecasts(needed)
  const items = useBudgetItems()
  const closedMonths = useClosedMonths()
  const [chosen, setChosen] = useState<Record<number, number>>({})

  const status = needed ? loadStatus(forecasts, items, closedMonths) : 'ready'
  const pending = sortByCollection((needed ? (forecasts.data ?? []) : []).filter((f) => f.collection_year === year && f.collection_month === month))
  const targets = openMonths(fromIndex(toIndex({ year, month }) + 1), closedMonths.data ?? [], 12)
  const targetOf = (id: number) => fromIndex(chosen[id] ?? toIndex(targets[0]!))

  function changeOpen(next: boolean) {
    if (next) setChosen({})
    setOpen(next)
  }

  async function confirm() {
    if (closed) {
      await reopenMonth.mutateAsync({ year, month })
      showSuccess(`${label} riaperto: le viste tornano al previsto.`)
    } else {
      await closeMonth.mutateAsync({ year, month, moves: pending.map((f) => ({ id: f.id, ...targetOf(f.id) })) })
      showSuccess(`${label} chiuso: le viste mostrano il reale.`)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={changeOpen}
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
      confirmDisabled={status !== 'ready'}
      onConfirm={confirm}
    >
      {status !== 'ready' && <LoadState status={status} error="Non riesco a controllare gli incassi previsti. Riprova più tardi." />}
      {status === 'ready' && pending.length > 0 && (
        <div className="month-close">
          <p>
            {pending.length === 1 ? 'Un incasso previsto non è ancora arrivato.' : `${pending.length} incassi previsti non sono ancora arrivati.`}{' '}
            Scegli in quale mese li aspetti. Se invece sono già arrivati, annulla e usa «Incassato» nella scheda del cliente.
          </p>
          {pending.map((f) => {
            const name = items.data?.find((i) => i.id === f.budget_item_id)?.name ?? '—'
            return (
              <Field key={f.id} label={`${name} · ${formatAmount(forecastAmount(f))} · lavoro di ${monthLabel(workMonthOf(f))}`}>
                {(p) => (
                  <select {...p} value={toIndex(targetOf(f.id))} onChange={(e) => setChosen((c) => ({ ...c, [f.id]: Number(e.target.value) }))}>
                    {targets.map((target) => (
                      <option key={toIndex(target)} value={toIndex(target)}>
                        Incasso a {monthLabel(target)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            )
          })}
        </div>
      )}
    </ConfirmDialog>
  )
}
