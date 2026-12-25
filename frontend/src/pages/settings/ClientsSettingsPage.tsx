import { useState } from 'react'
import { Link } from 'react-router'
import { useBudgetItems, useMacroAreas } from '../../api/classification.queries.ts'
import { useOpenForecasts } from '../../api/revenue.queries.ts'
import { useYearTransactions } from '../../api/transactions.queries.ts'
import NewClientDialog from '../../components/clients/NewClientDialog.tsx'
import LoadState from '../../components/LoadState.tsx'
import StatusBadge from '../../components/StatusBadge.tsx'
import { clientItems, collectionMonthOf, monthLabel, sortByCollection, sumIncome, toIndex, totalAmount } from '../../lib/collections.ts'
import { formatAmount } from '../../lib/format-amount.ts'
import { loadStatus } from '../../lib/query-status.ts'
import { paths } from '../../paths.ts'
import './settings.css'
import './ClientPage.css'

export default function ClientsSettingsPage() {
  const year = new Date().getFullYear()
  const macroAreas = useMacroAreas()
  const budgetItems = useBudgetItems()
  const forecasts = useOpenForecasts()
  const transactions = useYearTransactions(year)
  const [showArchived, setShowArchived] = useState(false)
  const status = loadStatus(macroAreas, budgetItems, forecasts, transactions)

  const all = clientItems(macroAreas.data ?? [], budgetItems.data ?? [])
  const clients = all.filter((c) => showArchived || !c.archived)

  return (
    <main className="settings clients">
      <h1>Clienti</h1>
      {status !== 'ready' ? (
        <LoadState status={status} error="Non riesco a leggere i clienti. Riprova più tardi." className="settings__status" />
      ) : (
        <>
          <NewClientDialog />
          {clients.length === 0 && <p className="settings__status">Nessun cliente. Tocca «Nuovo cliente» per aggiungere il primo.</p>}
          <ul className="settings__links clients__list">
            {clients.map((client) => {
              const open = sortByCollection((forecasts.data ?? []).filter((f) => f.budget_item_id === client.id))
              const next = open[0]
              const nextMonth = next && collectionMonthOf(next)
              const nextAmount = totalAmount(open.filter((f) => nextMonth && toIndex(collectionMonthOf(f)) === toIndex(nextMonth)))
              const collected = sumIncome((transactions.data ?? []).filter((t) => t.budget_item_id === client.id))
              return (
                <li key={client.id}>
                  <Link to={paths.client(client.id)} className="settings__link">
                    <span className="clients__name">
                      <span className="settings__link-title">{client.name}</span>
                      {client.archived && <StatusBadge>Archiviato</StatusBadge>}
                    </span>
                    <span className="clients__figure">
                      <span>Incassato nel {year}</span>
                      <span className="num">{formatAmount(collected)}</span>
                    </span>
                    <span className="clients__figure">
                      <span>Da incassare</span>
                      <span className="num">{formatAmount(totalAmount(open))}</span>
                    </span>
                    <span className="settings__link-text">
                      {nextMonth
                        ? `Prossimo: ${monthLabel(nextMonth)}, ${formatAmount(nextAmount)}`
                        : 'Nessun incasso previsto'}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
          {all.some((c) => c.archived) && (
            <label className="clients__toggle">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Mostra anche gli archiviati
            </label>
          )}
        </>
      )}
    </main>
  )
}
