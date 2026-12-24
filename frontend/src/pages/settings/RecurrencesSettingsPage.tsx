import { useState } from 'react'
import type { Recurrence } from 'budget-planner-shared'
import { useAccounts } from '../../api/accounts.queries.ts'
import { useBudgetItems, useCategories, useMacroAreas } from '../../api/classification.queries.ts'
import {
  useArchiveRecurrence,
  useCreateRecurrenceWithOccurrences,
  useRecurrences,
  useUpdateRecurrenceWithOccurrences,
} from '../../api/recurrences.queries.ts'
import Amount from '../../components/Amount.tsx'
import Button from '../../components/Button.tsx'
import RecurrenceOccurrencesDialog from '../../components/RecurrenceOccurrencesDialog.tsx'
import RecurrenceFormDialog from '../../components/RecurrenceFormDialog.tsx'
import { useSnackbar } from '../../components/Snackbar.tsx'
import { formatDate, todayIso } from '../../lib/dates.ts'
import { emptyRecurrenceForm, frequencyLabel, type RecurrenceFormState } from '../../lib/recurrence-form.ts'
import './RecurrencesSettingsPage.css'
import './settings.css'
import { categoryGroups } from '../use-transaction-form-options.ts'
import ConfirmDialog from '../../components/ConfirmDialog.tsx'
import { loadStatus } from '../../lib/query-status.ts'
import LoadState from '../../components/LoadState.tsx'

const ORDER = [{ column: 'sort_order' as const }, { column: 'id' as const }]

function formFor(recurrence: Recurrence): RecurrenceFormState {
  return {
    name: recurrence.name,
    budgetItemId: String(recurrence.budget_item_id),
    categoryId: String(recurrence.category_id),
    accountId: String(recurrence.account_id),
    amountText: String(recurrence.base_amount).replace('.', ','),
    frequency: recurrence.frequency,
    startDate: recurrence.start_date,
    endDate: recurrence.end_date ?? '',
  }
}

export default function RecurrencesSettingsPage() {
  const recurrences = useRecurrences({ orderBy: [{ column: 'name' }] })
  const budgetItems = useBudgetItems({ orderBy: ORDER })
  const accounts = useAccounts({ orderBy: ORDER })
  const categories = useCategories()
  const macroAreas = useMacroAreas()
  const create = useCreateRecurrenceWithOccurrences()
  const update = useUpdateRecurrenceWithOccurrences()
  const archive = useArchiveRecurrence()
  const { showSuccess } = useSnackbar()
  const [showArchived, setShowArchived] = useState(false)
  const [toArchive, setToArchive] = useState<Recurrence | null>(null)

  const status = loadStatus(recurrences, budgetItems, accounts, categories, macroAreas)
  const itemName = new Map((budgetItems.data ?? []).map((item) => [item.id, item.name]))
  const itemKind = new Map((budgetItems.data ?? []).map((item) => [item.id, item.kind]))
  const categoryName = new Map((categories.data ?? []).map((category) => [category.id, category.name]))
  const accountName = new Map((accounts.data ?? []).map((account) => [account.id, account.name]))
  const all = recurrences.data ?? []
  const visible = all.filter((row) => showArchived || !row.archived)
  const hasArchived = all.some((row) => row.archived)

  // Voci, categorie e conti archiviati non si scelgono; in modifica restano quelli già usati dalla ricorrenza.
  const choicesFor = (keepCategory?: number, keepAccount?: number) => ({
    groups: categoryGroups(macroAreas.data ?? [], budgetItems.data ?? [], categories.data ?? [], keepCategory),
    accounts: (accounts.data ?? []).filter((account) => !account.archived || account.id === keepAccount),
  })

  async function confirmArchive() {
    if (!toArchive) return
    await archive.mutateAsync({ recurrenceId: toArchive.id, today: todayIso() })
    showSuccess(`${toArchive.name} archiviata: le scadenze passate restano.`)
  }

  const newChoices = choicesFor()

  return (
    <main className="settings">
      <h1>Ricorrenze</h1>
      {status !== 'ready' ? (
        <LoadState status={status} error="Non riesco a leggere le ricorrenze. Riprova più tardi." className="settings__status" />
      ) : (
        <>
          {(newChoices.groups.length === 0 || newChoices.accounts.length === 0) && (
            <p className="settings__status">
              Per creare una ricorrenza servono un conto e una categoria.
            </p>
          )}
          <RecurrenceFormDialog
            title="Nuova ricorrenza"
            submitLabel="Crea"
            trigger={<Button className="recurrences__new" disabled={newChoices.groups.length === 0 || newChoices.accounts.length === 0}>Nuova ricorrenza</Button>}
            initial={emptyRecurrenceForm(todayIso())}
            groups={newChoices.groups}
            accounts={newChoices.accounts}
            onSubmit={async (values) => {
              const { recurrence, createdCount } = await create.mutateAsync({ values, referenceDate: todayIso() })
              showSuccess(`${recurrence.name} creata: ${createdCount} scadenze nel budget.`)
            }}
          />
          {hasArchived && (
            <label className="recurrences__toggle">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Mostra archiviate
            </label>
          )}
          {visible.length === 0 ? (
            <p className="settings__status">Nessuna ricorrenza.</p>
          ) : (
            <ul className="recurrences" aria-label="Ricorrenze">
              {visible.map((row) => {
                const choices = choicesFor(row.category_id, row.account_id)
                return (
                  <li key={row.id} className={row.archived ? 'recurrence recurrence--archived' : 'recurrence'}>
                    <div className="recurrence__head">
                      <span className="recurrence__name">{row.name}</span>
                      {row.archived && <span className="recurrence__badge">Archiviata</span>}
                      <Amount value={itemKind.get(row.budget_item_id) === 'income' ? row.base_amount : -row.base_amount} explicitPlus />
                    </div>
                    <p className="recurrence__detail">
                      {itemName.get(row.budget_item_id) ?? '—'} › {categoryName.get(row.category_id) ?? '—'} · {accountName.get(row.account_id) ?? '—'}
                    </p>
                    <p className="recurrence__detail">
                      {frequencyLabel(row.frequency)} · dal {formatDate(row.start_date)}
                      {row.end_date ? ` al ${formatDate(row.end_date)}` : ', senza fine'}
                    </p>
                    <div className="recurrence__actions">
                      <RecurrenceOccurrencesDialog recurrence={row} kind={itemKind.get(row.budget_item_id) === 'income' ? 'income' : 'expense'} />
                      {!row.archived && (
                        <>
                          <RecurrenceFormDialog
                            title={`Modifica ${row.name}`}
                            submitLabel="Salva"
                            description="Cambiano solo le scadenze future non modificate a mano; le passate restano."
                            trigger={<button type="button" className="text-link" aria-label={`Modifica ${row.name}`}>Modifica</button>}
                            initial={formFor(row)}
                            groups={choices.groups}
                            accounts={choices.accounts}
                            onSubmit={async (values) => {
                              await update.mutateAsync({ recurrenceId: row.id, values, today: todayIso() })
                              showSuccess(`${values.name} aggiornata.`)
                            }}
                          />
                          <button type="button" className="text-link text-link--quiet" aria-label={`Archivia ${row.name}`} onClick={() => setToArchive(row)}>
                            Archivia
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
      <ConfirmDialog
        open={toArchive !== null}
        onOpenChange={(open) => !open && setToArchive(null)}
        title={<>Archiviare {toArchive?.name}?</>}
        description="Le scadenze future non modificate a mano vengono eliminate dal budget; quelle passate e quelle modificate restano."
        confirmLabel="Archivia"
        onConfirm={confirmArchive}
      />
    </main>
  )
}
