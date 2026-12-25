import { useState, type ReactNode } from 'react'
import type { Account, Category, RevenueForecast, Transaction } from 'budget-planner-shared'
import { useCollectRevenue, useLinkForecast } from '../../api/revenue.queries.ts'
import { collectionComment, forecastAmount, monthLabel, sortByCollection, workMonthOf } from '../../lib/collections.ts'
import { formatDate, isValidIsoDate, todayIso } from '../../lib/dates.ts'
import { formatAmount } from '../../lib/format-amount.ts'
import { parseAmount } from '../../lib/parse-amount.ts'
import Button from '../Button.tsx'
import ChoiceChips from '../ChoiceChips.tsx'
import Field from '../Field.tsx'
import Form from '../Form.tsx'
import { useSnackbar } from '../Snackbar.tsx'
import ActionDialog, { DialogActions } from './ActionDialog.tsx'
import ForecastChecklist from './ForecastChecklist.tsx'

interface Props {
  /** La previsione da cui si è partiti: è già spuntata. */
  forecast: RevenueForecast
  /** Tutte le previsioni aperte del cliente. */
  openForecasts: readonly RevenueForecast[]
  accounts: readonly Account[]
  categories: readonly Category[]
  /** Movimenti del cliente, dal più recente. */
  transactions: readonly Transaction[]
  /** Id dei movimenti già agganciati a una previsione (non si possono agganciare di nuovo). */
  linkedIds: ReadonlySet<number>
}

function CollectForm({ forecast, openForecasts, accounts, categories, transactions, linkedIds, onDone }: Props & { onDone: () => void }) {
  const collect = useCollectRevenue()
  const link = useLinkForecast()
  const { showSuccess } = useSnackbar()
  const active = accounts.filter((a) => !a.archived)
  const usable = categories.filter((c) => !c.archived)
  const incomes = transactions.filter((t) => t.type === 'income')
  const unlinked = incomes.filter((t) => !linkedIds.has(t.id))
  const lastAccount = incomes.find((t) => active.some((a) => a.id === t.account_id))?.account_id
  const lastCategory = incomes.find((t) => usable.some((c) => c.id === t.category_id))?.category_id

  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [selected, setSelected] = useState<Set<number>>(() => new Set([forecast.id]))
  // L'elenco degli altri incassi si apre solo se serve: di solito basta confermare.
  const [showAll, setShowAll] = useState(false)
  const chosen = sortByCollection(openForecasts.filter((f) => selected.has(f.id)))
  const several = chosen.length > 1
  const [date, setDate] = useState(todayIso)
  // Importo e commento di ogni previsione; finché non si scrivono a mano seguono quelli proposti.
  const [amounts, setAmounts] = useState<Record<number, string>>({})
  const [comments, setComments] = useState<Record<number, string>>({})
  const amountOf = (f: RevenueForecast) => amounts[f.id] ?? forecastAmount(f).toFixed(2).replace('.', ',')
  const commentOf = (f: RevenueForecast) => comments[f.id] ?? collectionComment(f)
  const [accountId, setAccountId] = useState(() => String(lastAccount ?? (active.length === 1 ? active[0]!.id : '')))
  const [categoryId, setCategoryId] = useState(() => String(usable.length === 1 ? usable[0]!.id : (lastCategory ?? '')))
  const [transactionId, setTransactionId] = useState(() => (unlinked.length === 1 ? String(unlinked[0]!.id) : ''))
  const [errors, setErrors] = useState<{ amounts?: Record<number, string>; date?: string; account?: string; category?: string; transaction?: string }>({})
  const picked = unlinked.find((t) => String(t.id) === transactionId)

  async function submit() {
    if (chosen.length === 0) return
    // Un movimento già registrato copre una sola previsione: quella da cui si è partiti.
    if (mode === 'existing') {
      if (!picked) return setErrors({ transaction: 'Scegli il movimento.' })
      setErrors({})
      await link.mutateAsync({ forecastId: forecast.id, transactionId: picked.id })
      showSuccess('Incasso agganciato al movimento.')
      return onDone()
    }
    const wrong = chosen.filter((f) => !((parseAmount(amountOf(f)) ?? 0) > 0))
    const next = {
      amounts: wrong.length ? Object.fromEntries(wrong.map((f) => [f.id, 'Scrivi un importo maggiore di zero.'])) : undefined,
      date: isValidIsoDate(date) ? undefined : 'Scegli una data valida.',
      account: accountId === '' ? 'Scegli il conto.' : undefined,
      category: categoryId === '' ? 'Scegli la categoria.' : undefined,
    }
    setErrors(next)
    if (next.amounts || next.date || next.account || next.category) return
    await collect.mutateAsync({
      date,
      accountId: Number(accountId),
      categoryId: Number(categoryId),
      items: chosen.map((f) => ({ forecastId: f.id, amount: parseAmount(amountOf(f))!, comment: commentOf(f).trim() || null })),
    })
    showSuccess(several ? `${chosen.length} incassi registrati tra i movimenti.` : 'Incasso registrato tra i movimenti.')
    onDone()
  }

  return (
    <Form className="client-form" onSubmit={submit}>
      {unlinked.length > 0 && (
        <ChoiceChips
          label="Il movimento"
          segmented
          options={[
            { value: 'new', label: 'Registralo ora' },
            { value: 'existing', label: 'È già tra i movimenti' },
          ]}
          value={mode}
          onChange={(value) => { setMode(value as 'new' | 'existing'); setErrors({}) }}
        />
      )}
      {showAll && mode === 'new' ? (
        <ForecastChecklist
          legend="Quali incassi sono arrivati"
          forecasts={openForecasts}
          selected={selected}
          onChange={(value) => { setSelected(value); setErrors({}) }}
        />
      ) : (
        <div>
          <p className="client-form__total">
            <span>Lavoro di {monthLabel(workMonthOf(forecast))}</span>
            <span className="num">{formatAmount(forecastAmount(forecast))}</span>
          </p>
          {openForecasts.length > 1 && mode === 'new' && (
            <Button variant="link" onClick={() => setShowAll(true)}>
              Sono arrivati anche altri incassi
            </Button>
          )}
        </div>
      )}
      {mode === 'new' ? (
        <>
          {usable.length === 0 && (
            <p className="move-dialog__notice">Questo cliente non ha una categoria: aggiungine una in «Voci e categorie».</p>
          )}
          <Field label="Data" required error={errors.date}>
            {(p) => <input {...p} type="date" value={date} onChange={(e) => { setDate(e.target.value); setErrors({}) }} />}
          </Field>
          <Field label="Conto" required error={errors.account}>
            {(p) => (
              <select {...p} value={accountId} onChange={(e) => { setAccountId(e.target.value); setErrors({}) }}>
                <option value="">Scegli…</option>
                {active.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            )}
          </Field>
          {usable.length > 1 && (
            <Field label="Categoria" required error={errors.category}>
              {(p) => (
                <select {...p} value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setErrors({}) }}>
                  <option value="">Scegli…</option>
                  {usable.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </Field>
          )}
          {chosen.map((f) => {
            const month = monthLabel(workMonthOf(f))
            const suffix = several ? ` di ${month}` : ''
            return (
              <fieldset key={f.id} className="client-income">
                <legend className="visually-hidden">Movimento per il lavoro di {month}</legend>
                <Field label={`Importo${suffix} (€)`} required error={errors.amounts?.[f.id]}>
                  {(p) => (
                    <input {...p} type="text" inputMode="decimal" autoComplete="off" value={amountOf(f)} onChange={(e) => { setAmounts((a) => ({ ...a, [f.id]: e.target.value })); setErrors({}) }} />
                  )}
                </Field>
                <Field label={`Commento${suffix}`}>
                  {(p) => <input {...p} type="text" autoComplete="off" value={commentOf(f)} onChange={(e) => setComments((c) => ({ ...c, [f.id]: e.target.value }))} />}
                </Field>
              </fieldset>
            )
          })}
          {several && (
            <p className="client-form__total">
              <span>{chosen.length} movimenti, in tutto</span>
              <strong className="num">{formatAmount(chosen.reduce((sum, f) => sum + Math.round((parseAmount(amountOf(f)) ?? 0) * 100), 0) / 100)}</strong>
            </p>
          )}
        </>
      ) : (
        <>
          <ChoiceChips
            label="Entrate di questo cliente non agganciate"
            required
            error={errors.transaction}
            options={unlinked.map((t) => ({
              value: String(t.id),
              label: `${formatDate(t.transaction_date)} · ${formatAmount(t.amount)}${t.comment ? ` · ${t.comment}` : ''}`,
            }))}
            value={transactionId}
            onChange={(value) => { setTransactionId(value); setErrors({}) }}
          />
          {picked && Math.round(picked.amount * 100) !== Math.round(forecastAmount(forecast) * 100) && (
            <p className="move-dialog__notice">
              Il movimento è di {formatAmount(picked.amount)}, l'incasso previsto di {formatAmount(forecastAmount(forecast))}.
            </p>
          )}
        </>
      )}
      <DialogActions submitLabel={mode === 'new' ? 'Registra incasso' : 'Aggancia'} disabled={chosen.length === 0 || (mode === 'new' && usable.length === 0)} />
    </Form>
  )
}

export default function CollectDialog({ trigger, ...props }: Props & { trigger: ReactNode }) {
  return (
    <ActionDialog trigger={trigger} title="Incassato">
      {(close) => <CollectForm {...props} onDone={close} />}
    </ActionDialog>
  )
}
