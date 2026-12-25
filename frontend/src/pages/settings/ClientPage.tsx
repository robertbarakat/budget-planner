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
import '../../components/SummaryCard.css'
import '../../components/PeriodShares.css'
import '../HomePage.css'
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

  const status = loadStatus(macroAreas, budgetItems, categories, cards, forecasts, transactions, accounts, closedMonths, recurrences)
  const back = (
    <Link to={paths.settingsClients} className="settings__back client__back">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 12H5m7-7-7 7 7 7" />
      </svg>
      Clienti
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
  const inYear = (y: number) => moves.filter((t) => monthOfDate(t.transaction_date).year === y)
  // Tutti i campi, sempre: quelli vuoti con il trattino.
  const rate = card?.usual_daily_rate != null ? `${formatAmount(card.usual_daily_rate)} al giorno` : null
  const until = card?.active_until ? formatDate(card.active_until) : null
  const details = [
    { label: 'Tariffa abituale', value: rate },
    { label: 'Fine contratto', value: until },
    ...DETAILS.map(([key, label]) => ({ label, value: card?.[key] ?? null })),
  ]
  const received = inYear(current.year)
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
        {!item.archived && (
          <ForecastDialog
            {...dialogProps}
            budgetItemId={id}
            card={card}
            history={history}
            trigger={<Button className="client-new">Aggiungi incasso previsto</Button>}
          />
        )}
      </div>

      <div className="client__boxes">
        <section className="home-card" aria-labelledby="client-due-title">
          <SectionTitle id="client-due-title">Da incassare</SectionTitle>
          <p className="home-card__big num">{formatAmount(totalAmount(open))}</p>
          <p className="home-card__hint">
            {open.length === 0 ? 'Nessun incasso previsto.' : `${open.length === 1 ? '1 incasso previsto' : `${open.length} incassi previsti`}`}
          </p>
        </section>
        <section className="home-card" aria-labelledby="client-next-title">
          <SectionTitle id="client-next-title">Prossimo incasso</SectionTitle>
          <p className="home-card__big num">{open[0] ? formatAmount(forecastAmount(open[0])) : '–'}</p>
          <p className="home-card__hint">
            {open[0] ? `A ${monthLabel(collectionMonthOf(open[0]))} · lavoro di ${monthLabel(workMonthOf(open[0]))}` : 'Nessun incasso previsto.'}
          </p>
        </section>
        <section className="home-card" aria-labelledby="client-received-title">
          <SectionTitle id="client-received-title">Incassato nel {current.year}</SectionTitle>
          <p className="home-card__big num">{formatAmount(sumIncome(received))}</p>
          <p className="home-card__hint">
            {received.length === 0 ? 'Ancora nessun incasso quest’anno.' : received.length === 1 ? '1 incasso' : `${received.length} incassi`}
          </p>
        </section>
      </div>

      <details className="shares__card client__info" open>
        <summary className="summary-card shares__summary">
          <SectionTitle>Anagrafica e accordo</SectionTitle>
          <span className="shares__chevron" aria-hidden="true" />
        </summary>
        <div className="client__panel">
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
          <dl className="client__details">
            {details.map((d) => (
              <div key={d.label}>
                <dt>{d.label}</dt>
                <dd>{d.value || '–'}</dd>
              </div>
            ))}
          </dl>
        </div>
      </details>

      <section className="client__section home-card" aria-label="Incassi previsti">
        <SectionTitle>Incassi previsti</SectionTitle>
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
                    trigger={<Button className="client__collect" aria-label={`Incassato: ${label}, lavoro di ${monthLabel(workMonthOf(f))}`}>Incassato</Button>}
                  />
                  <Button variant="link-quiet" aria-label={`Inevaso: ${label}, lavoro di ${monthLabel(workMonthOf(f))}`} onClick={() => setLosing(f)}>
                    Inevaso
                  </Button>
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
        {lost.length > 0 && (
          <details className="shares__card">
            <summary className="summary-card shares__summary">
              Inevasi
              <Amount value={totalAmount(lost)} colored={false} />
              <span className="shares__chevron" aria-hidden="true" />
            </summary>
            <ul className="client__moves client__panel" aria-label="Incassi inevasi">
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
          </details>
        )}
      </section>

      <section className="client__section home-card client__received" aria-label="Incassi ricevuti">
        <SectionTitle>Incassi ricevuti</SectionTitle>
        {years.length === 0 && <p className="settings__status">Ancora nessun incasso registrato.</p>}
        {years.map((y) => (
          <details key={y} className="shares__card">
            <summary className="summary-card shares__summary">
              {y}
              <Amount value={sumIncome(inYear(y))} colored={false} />
              <span className="shares__chevron" aria-hidden="true" />
            </summary>
            <ul className="client__moves client__panel">
              {inYear(y).map((t) => {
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
          </details>
        ))}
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
