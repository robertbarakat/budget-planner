import { useState } from 'react'
import { Link, useParams } from 'react-router'
import type { RevenueForecast } from 'budget-planner-shared'
import { useAccounts } from '../../api/accounts.queries.ts'
import { useClosedMonths } from '../../api/budget.queries.ts'
import { useBudgetItems, useCategories, useMacroAreas, useSetArchivedBudgetItem } from '../../api/classification.queries.ts'
import { useActiveRecurrences } from '../../api/recurrences.queries.ts'
import { useClients, useDeleteRevenueForecast, useRevenueForecasts, useUnlinkForecasts, useUpdateRevenueForecast } from '../../api/revenue.queries.ts'
import { useTransactions } from '../../api/transactions.queries.ts'
import Amount from '../../components/Amount.tsx'
import AmountRow from '../../components/AmountRow.tsx'
import Button from '../../components/Button.tsx'
import ClientDataDialog from '../../components/clients/ClientDataDialog.tsx'
import CollectDialog from '../../components/clients/CollectDialog.tsx'
import ForecastDialog from '../../components/clients/ForecastDialog.tsx'
import ConfirmDialog from '../../components/ConfirmDialog.tsx'
import LoadState from '../../components/LoadState.tsx'
import SectionTitle from '../../components/SectionTitle.tsx'
import { useSnackbar } from '../../components/Snackbar.tsx'
import StatusBadge from '../../components/StatusBadge.tsx'
import {
  clientItems,
  collectionMonthOf,
  forecastAmount,
  incomeValue,
  monthLabel,
  monthOfDate,
  sortByCollection,
  sumIncome,
  toIndex,
  totalAmount,
  workMonthOf,
} from '../../lib/collections.ts'
import { formatDate, todayIso } from '../../lib/dates.ts'
import { formatAmount } from '../../lib/format-amount.ts'
import { loadStatus } from '../../lib/query-status.ts'
import { paths } from '../../paths.ts'
import './settings.css'
import './ClientPage.css'

const DETAILS = [
  ['legal_name', 'Ragione sociale'],
  ['vat_number', 'Partita IVA'],
  ['tax_code', 'Codice fiscale'],
  ['address', 'Indirizzo'],
  ['email', 'Email'],
  ['phone', 'Telefono'],
  ['notes', 'Note'],
] as const

export default function ClientPage() {
  const id = Number(useParams().id)
  const macroAreas = useMacroAreas()
  const budgetItems = useBudgetItems()
  const categories = useCategories({ where: { budget_item_id: id || 0 }, orderBy: [{ column: 'sort_order' }, { column: 'id' }] })
  const cards = useClients()
  const forecasts = useRevenueForecasts({ where: { budget_item_id: id || 0 }, orderBy: [{ column: 'id' }] })
  const transactions = useTransactions({ budgetItemId: id || 0 })
  const accounts = useAccounts({ orderBy: [{ column: 'sort_order' }, { column: 'id' }] })
  const closedMonths = useClosedMonths()
  const recurrences = useActiveRecurrences()
  const remove = useDeleteRevenueForecast()
  const unlink = useUnlinkForecasts()
  const update = useUpdateRevenueForecast()
  const archive = useSetArchivedBudgetItem()
  const { showSuccess } = useSnackbar()
  const [deleting, setDeleting] = useState<RevenueForecast | null>(null)
  const [losing, setLosing] = useState<RevenueForecast | null>(null)
  const [unlinking, setUnlinking] = useState<number | null>(null)
  const [archiving, setArchiving] = useState(false)
  const [pickedYear, setPickedYear] = useState<number | null>(null)

  const status = loadStatus(macroAreas, budgetItems, categories, cards, forecasts, transactions, accounts, closedMonths, recurrences)
  const back = (
    <Link to={paths.settingsClients} className="settings__back">
      ← Clienti
    </Link>
  )
  const item = clientItems(macroAreas.data ?? [], budgetItems.data ?? []).find((c) => c.id === id)

  if (status !== 'ready' || !item) {
    return (
      <main className="settings client">
        {back}
        {status !== 'ready' ? (
          <LoadState status={status} error="Non riesco a leggere il cliente. Riprova più tardi." className="settings__status" />
        ) : (
          <p className="settings__status">Cliente non trovato.</p>
        )}
      </main>
    )
  }

  const card = cards.data!.find((c) => c.budget_item_id === id)
  const history = forecasts.data!
  const open = sortByCollection(history.filter((f) => f.transaction_id == null && f.lost_at == null))
  const lost = sortByCollection(history.filter((f) => f.lost_at != null))
  const moves = transactions.data!.filter((t) => t.type !== 'transfer')
  const linkedIds = new Set(history.flatMap((f) => (f.transaction_id == null ? [] : [f.transaction_id])))
  const current = monthOfDate(todayIso())
  const years = [...new Set(moves.map((t) => monthOfDate(t.transaction_date).year))].sort((a, b) => b - a)
  const year = pickedYear !== null && years.includes(pickedYear) ? pickedYear : years[0]
  const inYear = (y: number) => moves.filter((t) => monthOfDate(t.transaction_date).year === y)
  const details: { label: string; value: string }[] = DETAILS.flatMap(([key, label]) => (card?.[key] ? [{ label, value: card[key] }] : []))
  if (card?.active_until) details.unshift({ label: 'Fine contratto', value: formatDate(card.active_until) })
  if (card?.usual_daily_rate != null) details.unshift({ label: 'Tariffa abituale', value: `${formatAmount(card.usual_daily_rate)} al giorno` })
  const today = todayIso()
  const inUse = recurrences.data!.filter((r) => r.budget_item_id === id && (r.end_date === null || r.end_date >= today))
  const blocked = open.length > 0
    ? 'Ha incassi previsti aperti: incassali o eliminali prima di archiviare.'
    : inUse.length > 0
      ? `È usato dalle ricorrenze ${inUse.map((r) => `«${r.name}»`).join(', ')}: archiviale prima.`
      : null
  const dialogProps = { closedMonths: closedMonths.data!, current }

  return (
    <main className="settings client">
      {back}
      <div className="client__head">
        <h1>{item.name}</h1>
        {item.archived && <StatusBadge>Archiviato</StatusBadge>}
      </div>

      <section className="client__section" aria-label="Incassi previsti">
        <SectionTitle>Incassi previsti</SectionTitle>
        {open.length > 0 && (
          <p className="client__total">
            <span>Da incassare</span>
            <strong className="num">{formatAmount(totalAmount(open))}</strong>
          </p>
        )}
        {open.length === 0 && (
          <p className="settings__status">
            {item.archived ? 'Nessun incasso previsto.' : 'Nessun incasso previsto. Aggiungi giorni e tariffa: finiscono nel Budget.'}
          </p>
        )}
        <ul className="client__list">
          {open.map((f) => {
            const month = collectionMonthOf(f)
            const label = monthLabel(month)
            return (
              <li key={f.id} className="client__card">
                <div className="client__card-head">
                  <span className="client__card-title">Incasso a {label}</span>
                  {toIndex(month) < toIndex(current) && <StatusBadge>Mese passato</StatusBadge>}
                  <Amount value={forecastAmount(f)} colored={false} className="client__card-amount" />
                </div>
                <span className="client__meta">
                  Lavoro di {monthLabel(workMonthOf(f))} · {String(f.days).replace('.', ',')} giorni × {formatAmount(f.daily_rate)}
                </span>
                <div className="client__actions">
                  <CollectDialog
                    forecast={f}
                    openForecasts={open}
                    accounts={accounts.data!}
                    categories={categories.data!}
                    transactions={moves}
                    linkedIds={linkedIds}
                    trigger={<Button aria-label={`Incassato: ${label}, lavoro di ${monthLabel(workMonthOf(f))}`}>Incassato</Button>}
                  />
                  <Button variant="link-quiet" aria-label={`Inevaso: ${label}, lavoro di ${monthLabel(workMonthOf(f))}`} onClick={() => setLosing(f)}>
                    Inevaso
                  </Button>
                  <span className="client__break" />
                  <ForecastDialog
                    {...dialogProps}
                    budgetItemId={id}
                    card={card}
                    history={history}
                    forecast={f}
                    trigger={<Button variant="link" aria-label={`Modifica: ${label}, lavoro di ${monthLabel(workMonthOf(f))}`}>Modifica</Button>}
                  />
                  <Button variant="link-quiet" aria-label={`Elimina: ${label}, lavoro di ${monthLabel(workMonthOf(f))}`} onClick={() => setDeleting(f)}>
                    Elimina
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
        {!item.archived && (
          <ForecastDialog
            {...dialogProps}
            budgetItemId={id}
            card={card}
            history={history}
            trigger={<Button variant="secondary" className="client-new">Aggiungi incasso previsto</Button>}
          />
        )}
        {lost.length > 0 && (
          <ul className="client__moves" aria-label="Incassi inevasi">
            {lost.map((f) => (
              <AmountRow
                key={f.id}
                title={<>Lavoro di {monthLabel(workMonthOf(f))}</>}
                meta={<StatusBadge tone="negative">Inevaso</StatusBadge>}
                amount={forecastAmount(f)}
                colored={false}
                action={
                  <Button
                    variant="link"
                    aria-label={`Riapri: lavoro di ${monthLabel(workMonthOf(f))}`}
                    onClick={async () => {
                      await update.mutateAsync({ id: f.id, values: { lost_at: null } })
                      showSuccess('Incasso riaperto: è di nuovo da incassare.')
                    }}
                  >
                    Riapri
                  </Button>
                }
              />
            ))}
          </ul>
        )}
      </section>

      <section className="client__section" aria-label="Incassi ricevuti">
        <SectionTitle>Incassi ricevuti</SectionTitle>
        {year === undefined ? (
          <p className="settings__status">Ancora nessun incasso registrato.</p>
        ) : (
          <>
            <div className="client__years" role="group" aria-label="Anno">
              {years.map((y) => (
                <button key={y} type="button" aria-pressed={y === year} onClick={() => setPickedYear(y)}>
                  <span>{y}</span>
                  <span className="num">{formatAmount(sumIncome(inYear(y)))}</span>
                </button>
              ))}
            </div>
            <ul className="client__moves">
              {inYear(year).map((t) => {
                const covered = history.find((f) => f.transaction_id === t.id)
                return (
                  <AmountRow
                    key={t.id}
                    title={t.comment || 'Entrata'}
                    meta={[
                      formatDate(t.transaction_date),
                      accounts.data!.find((a) => a.id === t.account_id)?.name,
                      covered && `lavoro di ${monthLabel(workMonthOf(covered))}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    amount={incomeValue(t)}
                    colored={false}
                    action={
                      <div className="client__actions">
                        <Link to={paths.editTransaction(t.id)} className="text-link" aria-label={`Apri il movimento del ${formatDate(t.transaction_date)}`}>
                          Apri il movimento
                        </Link>
                        {covered && (
                          <Button variant="link-quiet" aria-label={`Togli aggancio del ${formatDate(t.transaction_date)}`} onClick={() => setUnlinking(t.id)}>
                            Togli aggancio
                          </Button>
                        )}
                      </div>
                    }
                  />
                )
              })}
            </ul>
          </>
        )}
      </section>

      <section className="client__section" aria-label="Anagrafica e accordo">
        <SectionTitle>Anagrafica e accordo</SectionTitle>
        {details.length === 0 ? (
          <p className="settings__status">Nessun dato oltre al nome.</p>
        ) : (
          <dl className="client__details">
            {details.map((d) => (
              <div key={d.label}>
                <dt>{d.label}</dt>
                <dd>{d.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="client__actions">
          <ClientDataDialog item={item} card={card} />
          {item.archived ? (
            <Button
              variant="link"
              onClick={async () => {
                await archive.mutateAsync({ id, archived: false })
                showSuccess('Cliente ripristinato.')
              }}
            >
              Ripristina
            </Button>
          ) : (
            <Button variant="link-quiet" onClick={() => setArchiving(true)}>
              Archivia cliente
            </Button>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        title="Eliminare l'incasso previsto?"
        description={
          deleting
            ? `${formatAmount(forecastAmount(deleting))} attesi a ${monthLabel(collectionMonthOf(deleting))}. Sparisce anche dal Budget e non si può annullare.`
            : ''
        }
        confirmLabel="Elimina"
        destructive
        onConfirm={async () => {
          if (!deleting) return
          await remove.mutateAsync(deleting.id)
          showSuccess('Incasso previsto eliminato.')
        }}
      />
      <ConfirmDialog
        open={losing !== null}
        onOpenChange={(next) => !next && setLosing(null)}
        title="Segnare come inevaso?"
        description={
          losing
            ? `${formatAmount(forecastAmount(losing))} per il lavoro di ${monthLabel(workMonthOf(losing))} risultano persi: escono da Budget, cassa prevista e stima delle tasse (i mesi chiusi non cambiano). Puoi riaprirlo quando vuoi.`
            : ''
        }
        confirmLabel="Segna inevaso"
        onConfirm={async () => {
          if (!losing) return
          await update.mutateAsync({ id: losing.id, values: { lost_at: new Date().toISOString() } })
          showSuccess('Segnato come inevaso.')
        }}
      />
      <ConfirmDialog
        open={unlinking !== null}
        onOpenChange={(next) => !next && setUnlinking(null)}
        title="Togliere l'aggancio?"
        description="L'incasso previsto torna da incassare. Il movimento resta registrato."
        confirmLabel="Togli aggancio"
        onConfirm={async () => {
          if (unlinking === null) return
          await unlink.mutateAsync(unlinking)
          showSuccess('Aggancio tolto.')
        }}
      />
      <ConfirmDialog
        open={archiving}
        onOpenChange={setArchiving}
        title={<>Archiviare {item.name}?</>}
        description={blocked ?? 'Sparisce dalle scelte di inserimento, ma lo storico resta. Si può ripristinare.'}
        confirmLabel="Archivia"
        confirmDisabled={blocked !== null}
        onConfirm={async () => {
          await archive.mutateAsync({ id, archived: true })
          showSuccess('Cliente archiviato.')
        }}
      />
    </main>
  )
}
