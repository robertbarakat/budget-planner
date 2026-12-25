import TaxNav from '../components/TaxNav.tsx'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useBudgetItems, useCategories } from '../api/classification.queries.ts'
import { useAllInstallments, useF24Deadlines, useF24DeadlinesDueInYear, useLinkDeadlineToTransaction } from '../api/tax.queries.ts'
import { useYearTransactions } from '../api/transactions.queries.ts'
import Amount from '../components/Amount.tsx'
import Button from '../components/Button.tsx'
import F24AmountDialog from '../components/F24AmountDialog.tsx'
import F24RateDialog from '../components/F24RateDialog.tsx'
import F24LinkDialog from '../components/F24LinkDialog.tsx'
import { useSnackbar } from '../components/Snackbar.tsx'
import YearSelector from '../components/YearSelector.tsx'
import PayF24Dialog from '../components/PayF24Dialog.tsx'
import SplitPlanDialog from '../components/SplitPlanDialog.tsx'
import { type PayableDeadline, type TaxRole } from '../lib/f24-pay.ts'
import { deadlineStatus, planDeadlines, statusLabels, taxTypeLabels } from '../lib/f24-plan.ts'
import { paths } from '../paths.ts'
import { useTaxSummary } from './use-tax-summary.ts'
import './F24Page.css'
import { formatDate, todayIso } from '../lib/dates.ts'
import { formatAbsoluteAmount } from '../lib/format-amount.ts'
import { differs } from '../lib/differs.ts'
import StatusBadge from '../components/StatusBadge.tsx'
import DisclosureButton from '../components/DisclosureButton.tsx'
import { loadStatus } from '../lib/query-status.ts'
import LoadState from '../components/LoadState.tsx'

const statusTone = { paid: 'positive', overdue: 'negative', due: 'muted', none: 'muted' } as const

export default function F24Page() {
  const [year, setYear] = useState(() => new Date().getFullYear())
  const current = useTaxSummary(year)
  const saved = useF24DeadlinesDueInYear(year)
  const { showSuccess } = useSnackbar()
  const items = useBudgetItems()
  const categories = useCategories()
  const allDeadlines = useF24Deadlines()
  const yearTransactions = useYearTransactions(year)
  const allInstallments = useAllInstallments()
  const unlink = useLinkDeadlineToTransaction()

  // Voci fiscali (ruolo `tax_role`) e prima categoria di ciascuna: servono a "Pago".
  const itemByRole = useMemo(() => new Map<TaxRole, number>((items.data ?? []).flatMap((i) => (i.tax_role ? [[i.tax_role, i.id] as [TaxRole, number]] : []))), [items.data])
  const categoryOfItem = useMemo(() => {
    const map = new Map<number, number>()
    for (const c of categories.data ?? []) if (!c.archived && !map.has(c.budget_item_id)) map.set(c.budget_item_id, c.id)
    return map
  }, [categories.data])
  const installmentById = useMemo(
    () => new Map((allInstallments.data ?? []).map((i) => [i.id, { number: i.number, interest: Number(i.interest) }])),
    [allInstallments.data],
  )

  // Quanto direbbe il calcolo per ogni scadenza singola (serve accanto agli importi scritti a mano).
  const computed = useMemo(() => {
    if (!current.summary || !current.parameters) return null
    return planDeadlines(year, { summary: current.summary, firstAdvanceDueDate: current.parameters.firstAdvanceDueDate }, current.previous ? { summary: current.previous.summary } : null, [], 'computed').deadlines
  }, [year, current.summary, current.parameters, current.previous])
  const computedOf = (d: { reference_year: number; tax_type: string; due_date: string }) => {
    if (!computed) return null
    const found = computed.find((c) => c.referenceYear === d.reference_year && c.taxType === d.tax_type && c.dueDate === d.due_date)
    return (found?.amountCents ?? 0) / 100
  }

  // Le righe (tributo e anno) della stessa rata: stessa rateizzazione e stesso numero.
  function rateRows(installmentId: number) {
    const all = allInstallments.data ?? []
    const found = all.find((i) => i.id === installmentId)
    if (!found) return []
    const paid = new Set((allDeadlines.data ?? []).flatMap((d) => (d.transaction_id === null || d.installment_id === null ? [] : [d.installment_id])))
    return all
      .filter((i) => i.plan_id === found.plan_id && i.number === found.number)
      .map((i) => ({ id: i.id, label: `${taxTypeLabels[i.tax_type]} ${i.reference_year}`, principal: Number(i.principal), interest: Number(i.interest), interestManual: i.is_interest_manual, paid: paid.has(i.id) }))
  }

  const rows = saved.data ?? []
  // Righe raggruppate per data: un F24 è l'insieme delle righe con la stessa scadenza.
  const groups = useMemo(() => {
    const byDate = new Map<string, typeof rows>()
    for (const d of rows) byDate.set(d.due_date, [...(byDate.get(d.due_date) ?? []), d])
    return [...byDate.entries()]
  }, [rows])
  // Spese dell'anno non ancora collegate a nessuna scadenza: un movimento non chiude due scadenze.
  const linkedIds = new Set((allDeadlines.data ?? []).flatMap((d) => (d.transaction_id === null ? [] : [d.transaction_id])))
  const candidates = (yearTransactions.data ?? [])
    .filter((t) => t.type === 'expense' && !linkedIds.has(t.id))
    .map((t) => ({ id: t.id, date: t.transaction_date, amount: Number(t.amount), comment: t.comment }))
  const total = rows.reduce((sum, d) => sum + Number(d.amount), 0)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  // Finché manca una di queste letture la pagina direbbe cose false (parametri o voci «mancanti»).
  const status = loadStatus(current.status, saved, items, categories, allDeadlines, yearTransactions, allInstallments)
  return (
    <main className="f24-page">
      <h1>Tasse e contributi</h1>
      <TaxNav />
      <h2>Calendario F24</h2>
      <YearSelector year={year} onChange={setYear} />
      {status !== 'ready' ? (
        <LoadState status={status} error="Non riesco a leggere il calendario. Riprova più tardi." className="f24-page__note" />
      ) : (
        <>
          {!current.summary ? (
            <p className="f24-page__note">
              Mancano i parametri fiscali del {year}: inseriscili in <Link to={paths.taxParameters}>Parametri fiscali</Link>.
            </p>
          ) : (
            <p className="f24-page__note">
              Scadenze calcolate su quanto hai già incassato: si aggiornano da sole. Quelle versate, scritte a mano o a rate non cambiano.
            </p>
          )}
          {rows.length === 0 ? (
            <p className="f24-page__note">Nessuna scadenza salvata per il {year}.</p>
          ) : (
            <>
              {groups.map(([dueDate, group]) => {
                const editable = group.some((d) => d.transaction_id === null)
                // Le righe a zero non si versano.
                const unpaid = group.filter((d) => d.transaction_id === null && Number(d.amount) > 0)
                // «Rateizza» vale per tutto l'F24 di giugno: saldo e primo acconto, INPS e imposta, non ancora versati.
                const splittable = unpaid.filter((d) => d.installment_id === null)
                const groupTotal = group.reduce((sum, d) => sum + Number(d.amount), 0)
                const isOpen = openGroups[dueDate] ?? editable
                const groupStatus = unpaid.length === 0 ? (editable && !group.some((d) => d.transaction_id !== null) ? 'none' : 'paid') : group.some((d) => deadlineStatus(d, todayIso()) === 'overdue') ? 'overdue' : 'due'
                return (
                  <section key={dueDate} className="f24-page__group" aria-label={`F24 del ${formatDate(dueDate)}`}>
                    <div className="f24-page__group-head">
                      <DisclosureButton className="f24-page__group-toggle" expanded={isOpen} onToggle={() => setOpenGroups((current) => ({ ...current, [dueDate]: !isOpen }))}>
                        <span className="f24-page__group-title">
                          F24 {formatDate(dueDate)}
                          <StatusBadge tone={statusTone[groupStatus]}>{statusLabels[groupStatus]}</StatusBadge>
                        </span>
                        <Amount value={groupTotal} colored={false} />
                      </DisclosureButton>
                    </div>
                    {isOpen && (
                    <>
                      {unpaid.length > 0 && (
                      <div className="f24-page__pay">
                      <PayF24Dialog
                        deadlines={unpaid.map<PayableDeadline>((d) => ({ id: d.id, tax_type: d.tax_type, due_date: d.due_date, amount: Number(d.amount), installment_id: d.installment_id }))}
                        installmentById={installmentById}
                        itemByRole={itemByRole}
                        categoryOfItem={categoryOfItem}
                        dueDate={dueDate}
                      />
                      {splittable.some((d) => d.advance_position === 1 || d.tax_type.endsWith('_balance')) && (
                        <SplitPlanDialog
                          description={`F24 del ${formatDate(dueDate)} a rate`}
                          firstDueDate={dueDate}
                          lines={splittable.map((d) => ({ taxType: d.tax_type, referenceYear: d.reference_year, total: Number(d.amount) }))}
                        />
                      )}
                      </div>
                      )}
                    <ul className="f24-page__list">
                      {group.map((d) => {
                        const status = deadlineStatus(d, todayIso())
                        const rate = d.installment_id === null ? undefined : installmentById.get(d.installment_id)
                        const computed = d.installment_id === null ? computedOf(d) : null
                        const label = `${taxTypeLabels[d.tax_type]} ${formatDate(d.due_date)}`
                        return (
                          <li key={d.id} className="f24-page__row">
                            <div className="f24-page__row-main">
                              <strong>{taxTypeLabels[d.tax_type]}</strong>
                              <span className="f24-page__row-sub">
                                <StatusBadge tone={statusTone[status]}>{statusLabels[status]}</StatusBadge>
                                <span className="f24-page__meta">
                                  Anno {d.reference_year}
                                  {rate ? ` · Rata ${rate.number}` : ''}
                                  {d.is_amount_manual ? ' · scritto a mano' : ''}
                                  {d.is_amount_manual && computed !== null && differs(Number(d.amount), computed) ? ` (il calcolo dice ${formatAbsoluteAmount(computed)})` : ''}
                                </span>
                              </span>
                            </div>
                            <div className="f24-page__row-side">
                              <Amount value={Number(d.amount)} colored={false} />
                            </div>
                            <div className="f24-page__actions">
                              {d.transaction_id === null ? (
                                <>
                                  {Number(d.amount) > 0 && <F24LinkDialog deadlineId={d.id} label={label} candidates={candidates} />}
                                  {d.installment_id === null ? (
                                    <F24AmountDialog id={d.id} label={label} amount={Number(d.amount)} manual={d.is_amount_manual} computed={computed} />
                                  ) : (
                                    rateRows(d.installment_id).length > 0 && (
                                      <F24RateDialog label={label} number={rate!.number} dueDate={d.due_date} rows={rateRows(d.installment_id)} />
                                    )
                                  )}
                                </>
                              ) : (
                                <>
                                  <Link to={paths.editTransaction(d.transaction_id)} className="text-link">
                                    Vedi movimento
                                  </Link>
                                  <Button
                                    variant="link-quiet"
                                    aria-label={`Scollega il movimento da ${label}`}
                                    onClick={async () => {
                                      await unlink.mutateAsync({ deadlineId: d.id, transactionId: null })
                                      showSuccess('Movimento scollegato: la scadenza torna da versare.')
                                    }}
                                  >
                                    Scollega
                                  </Button>
                                </>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                    </>
                    )}
                  </section>
                )
              })}
              <p className="f24-page__total">
                Totale calendario: <Amount value={total} colored={false} />
              </p>
            </>
          )}
        </>
      )}
    </main>
  )
}
