import TaxNav from '../components/TaxNav.tsx'
import { useMemo, useState } from 'react'
import { useAllInstallments, useCancelInstallmentPlan, useF24Deadlines, useInstallmentLines, useInstallmentPlans, useUpdateInstallmentPlan } from '../api/tax.queries.ts'
import Amount from '../components/Amount.tsx'
import StatusBadge from '../components/StatusBadge.tsx'
import { formatDate } from '../lib/dates.ts'
import ConfirmDialog from '../components/ConfirmDialog.tsx'
import SplitPlanDialog from '../components/SplitPlanDialog.tsx'
import InstallmentPlanFormDialog from '../components/InstallmentPlanFormDialog.tsx'
import { useSnackbar } from '../components/Snackbar.tsx'
import { taxTypeLabels } from '../lib/f24-plan.ts'
import { summarizePlan } from '../lib/installments.ts'
import './InstallmentsPage.css'
import Button from '../components/Button.tsx'
import { loadStatus } from '../lib/query-status.ts'
import LoadState from '../components/LoadState.tsx'

export default function InstallmentsPage() {
  const plans = useInstallmentPlans()
  const installments = useAllInstallments({ orderBy: [{ column: 'number' }] })
  const deadlines = useF24Deadlines()
  const planLines = useInstallmentLines()
  const update = useUpdateInstallmentPlan()
  const cancel = useCancelInstallmentPlan()
  const [cancelling, setCancelling] = useState<{ id: number; description: string } | null>(null)
  const { showSuccess } = useSnackbar()
  const [showArchived, setShowArchived] = useState(false)

  // Una rata è versata se la sua scadenza F24 ha un movimento collegato.
  const paidIds = useMemo(
    () => new Set((deadlines.data ?? []).flatMap((d) => (d.installment_id !== null && d.transaction_id !== null ? [d.installment_id] : []))),
    [deadlines.data],
  )
  const status = loadStatus(plans, installments, deadlines, planLines)
  const visible = (plans.data ?? []).filter((p) => showArchived || !p.archived)

  return (
    <main className="installments">
      <h1>Tasse e contributi</h1>
      <TaxNav />
      <h2>Rateizzazioni</h2>
      <InstallmentPlanFormDialog />
      <label className="installments__check">
        <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
        Mostra archiviate
      </label>
      {status !== 'ready' ? (
        <LoadState status={status} error="Non riesco a leggere le rateizzazioni. Riprova più tardi." className="installments__note" />
      ) : visible.length === 0 ? (
        <p className="installments__note">Nessuna rateizzazione.</p>
      ) : (
        <ul className="installments__list">
          {visible.map((plan) => {
            const rows = (installments.data ?? []).filter((i) => i.plan_id === plan.id)
            const lines = (planLines.data ?? []).filter((l) => l.plan_id === plan.id)
            const summary = summarizePlan(rows, paidIds)
            const byNumber = [...new Map(rows.map((r) => [r.number, r.due_date])).entries()].map(([number, dueDate]) => {
              const group = rows.filter((r) => r.number === number)
              return {
                number,
                dueDate,
                principal: group.reduce((t, r) => t + Number(r.principal), 0),
                interest: group.reduce((t, r) => t + Number(r.interest), 0),
                paid: group.every((r) => paidIds.has(r.id)),
              }
            })
            return (
              <li key={plan.id} className="installments__plan">
                <h2>
                  {plan.description}
                  {plan.archived ? ' (archiviata)' : ''}
                </h2>
                <div className="installments__block">
                  <h3>Cosa è rateizzato</h3>
                  <ul className="installments__lines" aria-label="Cosa è rateizzato">
                    {lines.map((l) => (
                      <li key={l.id}>
                        <span>
                          {taxTypeLabels[l.tax_type]} {l.reference_year}
                          {l.last_number !== null && <span className="installments__interest"> · fino alla rata {l.last_number}</span>}
                        </span>
                        <Amount value={Number(l.total_amount ?? l.quota)} colored={false} />
                      </li>
                    ))}
                  </ul>
                </div>
                {summary ? (
                  <dl className="installments__summary">
                    <div><dt>Interessi totali</dt><dd><Amount value={summary.interest} colored={false} /></dd></div>
                    <div><dt>Residuo</dt><dd><Amount value={summary.remaining} colored={false} /></dd></div>
                    <div>
                      <dt>Rata successiva</dt>
                      <dd>{summary.next ? <>n. {summary.next.number} · {formatDate(summary.next.dueDate)} · <Amount value={summary.next.amount} colored={false} /></> : 'Nessuna: tutte versate'}</dd>
                    </div>
                  </dl>
                ) : (
                  <p role="alert" className="installments__note">Le rate non tornano con l'importo rateizzato: controlla i dati.</p>
                )}
                <div className="installments__rows" role="table" aria-label="Rate">
                  <div className="installments__row installments__row--head" role="row">
                    <span role="columnheader">Rata</span>
                    <span role="columnheader">Scadenza</span>
                    <span role="columnheader">Importo</span>
                    <span role="columnheader">di cui interessi</span>
                    <span role="columnheader">Stato</span>
                  </div>
                  {byNumber.map((r) => (
                    <div key={r.number} className="installments__row" role="row">
                      <strong role="cell">{r.number}</strong>
                      <span role="cell">{formatDate(r.dueDate)}</span>
                      <span role="cell"><Amount value={r.principal + r.interest} colored={false} /></span>
                      <span role="cell">{r.interest > 0 ? <Amount value={r.interest} colored={false} /> : '–'}</span>
                      <span role="cell"><StatusBadge tone={r.paid ? 'positive' : 'muted'}>{r.paid ? 'Versata' : 'Da versare'}</StatusBadge></span>
                    </div>
                  ))}
                </div>
                <div className="installments__actions">
                {lines.length > 0 && (lines.every((l) => l.total_amount) ? (
                  <SplitPlanDialog
                    description={plan.description}
                    lines={lines.map((l) => ({ taxType: l.tax_type, referenceYear: l.reference_year, total: Number(l.total_amount) }))}
                    firstDueDate={rows[0]?.due_date ?? ''}
                    edit={{ planId: plan.id, installments: rows, paidIds }}
                  />
                ) : (
                  <InstallmentPlanFormDialog
                    edit={{
                      planId: plan.id,
                      description: plan.description,
                      lines: lines.map((l) => ({ tax_type: l.tax_type, reference_year: l.reference_year, quota: Number(l.quota), last_number: l.last_number })),
                      installments: rows.map((r) => ({ id: r.id, number: r.number, due_date: r.due_date })),
                      frozenIds: new Set(rows.filter((r) => paidIds.has(r.id)).map((r) => r.id)),
                    }}
                  />
                ))}
                {!rows.some((r) => paidIds.has(r.id)) && (
                  <Button variant="link-quiet" aria-label={`Annulla ${plan.description}`} onClick={() => setCancelling({ id: plan.id, description: plan.description })}>
                    Annulla rateizzazione
                  </Button>
                )}
                <Button
                  variant="link-quiet"
                  aria-label={`${plan.archived ? 'Ripristina' : 'Archivia'} ${plan.description}`}
                  onClick={async () => {
                    await update.mutateAsync({ id: plan.id, values: { archived: !plan.archived } })
                    showSuccess(plan.archived ? 'Rateizzazione ripristinata.' : 'Rateizzazione archiviata.')
                  }}
                >
                  {plan.archived ? 'Ripristina' : 'Archivia'}
                </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(next) => !next && setCancelling(null)}
        title="Annullare la rateizzazione?"
        description={`${cancelling?.description ?? ''}: le rate si cancellano e nel calendario torna l'importo intero.`}
        confirmLabel="Annulla rateizzazione"
        onConfirm={async () => {
          if (!cancelling) return
          await cancel.mutateAsync(cancelling.id)
          showSuccess('Rateizzazione annullata: torna l\'importo intero.')
        }}
      />
    </main>
  )
}
