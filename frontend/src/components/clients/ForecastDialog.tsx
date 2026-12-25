import { useState, type ReactNode } from 'react'
import type { Client, ClosedMonth, RevenueForecast } from 'budget-planner-shared'
import { useCreateRevenueForecast, useUpdateRevenueForecast } from '../../api/revenue.queries.ts'
import { collectionMonthOf, forecastAmount, fromIndex, isClosed, monthLabel, openMonths, toIndex, workMonthOf, type YearMonth } from '../../lib/collections.ts'
import { formatDate } from '../../lib/dates.ts'
import { formatAmount } from '../../lib/format-amount.ts'
import { parseAmount } from '../../lib/parse-amount.ts'
import { proposeCollection } from '../../lib/revenue-forecast.ts'
import Field from '../Field.tsx'
import Form from '../Form.tsx'
import { useSnackbar } from '../Snackbar.tsx'
import ActionDialog, { DialogActions } from './ActionDialog.tsx'
import MonthFields from './MonthFields.tsx'

interface Props {
  budgetItemId: number
  card: Client | undefined
  /** Tutte le previsioni del cliente: servono per proporre mese e tariffa. */
  history: readonly RevenueForecast[]
  closedMonths: readonly Pick<ClosedMonth, 'year' | 'month'>[]
  current: YearMonth
  /** La previsione da modificare; senza, se ne aggiunge una. */
  forecast?: RevenueForecast
}

const numberText = (value: number | null | undefined) => (value == null ? '' : String(value).replace('.', ','))

function ForecastForm({ budgetItemId, card, history, closedMonths, current, forecast, onDone }: Props & { onDone: () => void }) {
  const create = useCreateRevenueForecast()
  const update = useUpdateRevenueForecast()
  const { showSuccess } = useSnackbar()
  const lastWork = history.length ? Math.max(...history.map((f) => toIndex(workMonthOf(f)))) : null
  const lastRate = [...history].sort((a, b) => b.id - a.id)[0]?.daily_rate
  const [work, setWork] = useState<YearMonth>(() => (forecast ? workMonthOf(forecast) : lastWork === null ? current : fromIndex(lastWork + 1)))
  const [chosen, setChosen] = useState<YearMonth | null>(() => (forecast ? collectionMonthOf(forecast) : null))
  const [daysText, setDaysText] = useState(numberText(forecast?.days))
  const [rateText, setRateText] = useState(numberText(forecast?.daily_rate ?? card?.usual_daily_rate ?? lastRate))
  // Una chiave per apertura della finestra: lo stesso invio ripetuto salva una volta sola.
  const [requestId] = useState(() => crypto.randomUUID())
  const [errors, setErrors] = useState<{ days?: string; rate?: string; year?: string; collection?: string }>({})

  const proposed = proposeCollection(work.year, work.month, [...history])
  const collection = chosen ?? openMonths(proposed, closedMonths, 1)[0] ?? proposed
  const days = parseAmount(daysText)
  const rate = parseAmount(rateText)
  const afterContract = card?.active_until && toIndex(work) > toIndex({ year: Number(card.active_until.slice(0, 4)), month: Number(card.active_until.slice(5, 7)) })

  async function submit() {
    const unchanged = forecast && toIndex(collection) === toIndex(collectionMonthOf(forecast))
    const validYear = (value: YearMonth) => value.year >= 2000 && value.year <= 2100
    const next = {
      days: days === null || days <= 0 || days > 31 ? 'I giorni devono essere più di 0 e al massimo 31.' : undefined,
      rate: rate === null || rate < 0 ? 'Inserisci la tariffa giornaliera.' : undefined,
      year: validYear(work) ? undefined : 'Controlla l\'anno.',
      collection: !validYear(collection)
        ? 'Controlla l\'anno.'
        : !unchanged && isClosed(closedMonths, collection)
          ? `${monthLabel(collection)} è chiuso: scegli un altro mese.`
          : undefined,
    }
    setErrors(next)
    if (next.days || next.rate || next.year || next.collection) return
    const values = {
      budget_item_id: budgetItemId,
      work_year: work.year,
      work_month: work.month,
      collection_year: collection.year,
      collection_month: collection.month,
      days: days!,
      daily_rate: rate!,
    }
    if (forecast) await update.mutateAsync({ id: forecast.id, values })
    else await create.mutateAsync({ ...values, request_id: requestId })
    showSuccess(forecast ? 'Incasso previsto aggiornato.' : 'Incasso previsto aggiunto: è nel Budget.')
    onDone()
  }

  return (
    <Form className="client-form" onSubmit={submit}>
      <div className="client-pair client-pair--even">
        <Field label="Giorni" required error={errors.days}>
          {(p) => <input {...p} type="text" inputMode="decimal" autoComplete="off" value={daysText} onChange={(e) => { setDaysText(e.target.value); setErrors({}) }} />}
        </Field>
        <Field label="Tariffa (€ al giorno)" required error={errors.rate}>
          {(p) => <input {...p} type="text" inputMode="decimal" autoComplete="off" value={rateText} onChange={(e) => { setRateText(e.target.value); setErrors({}) }} />}
        </Field>
      </div>
      <MonthFields label="Mese di lavoro" value={work} onChange={(value) => { setWork(value); if (!forecast) setChosen(null); setErrors({}) }} error={errors.year} />
      {afterContract && <p className="move-dialog__notice">Il contratto finisce il {formatDate(card.active_until!)}: questo mese è dopo.</p>}
      <MonthFields label="Mese di incasso" value={collection} onChange={(value) => { setChosen(value); setErrors({}) }} error={errors.collection} />
      <p className="client-form__total" aria-live="polite">
        Totale: <strong className="num">{days !== null && rate !== null ? formatAmount(forecastAmount({ days, daily_rate: rate })) : '—'}</strong>
      </p>
      <DialogActions submitLabel={forecast ? 'Salva' : 'Aggiungi'} />
    </Form>
  )
}

export default function ForecastDialog({ trigger, ...props }: Props & { trigger: ReactNode }) {
  return (
    <ActionDialog trigger={trigger} title={props.forecast ? 'Modifica incasso previsto' : 'Nuovo incasso previsto'}>
      {(close) => <ForecastForm {...props} onDone={close} />}
    </ActionDialog>
  )
}
