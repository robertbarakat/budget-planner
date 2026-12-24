import { useState, type ReactNode } from 'react'
import { monthName } from '../lib/months.ts'
import type { DriverApplyPlan } from '../lib/driver-apply.ts'
import Button from './Button.tsx'
import './ApplyDriverDialog.css'
import ConfirmDialog from './ConfirmDialog.tsx'

export interface ApplyDriverDialogProps {
  plan: DriverApplyPlan
  /** Motivo per cui non si può applicare (es. mancano tariffe); il pulsante resta visibile ma disabilitato. */
  disabledReason?: string
  onConfirm: () => void | Promise<void>
  /** Titolo e testo della conferma; di default quelli del driver ricavi. */
  title?: string
  description?: string
  /** Messaggio quando non c'è nulla da applicare. */
  nothingToDoText?: string
  /** Campi aggiuntivi nella finestra (es. la scelta della voce). */
  children?: ReactNode
}

const label = (value: { year: number; month: number }) => `${monthName(value.month)} ${value.year}`

/** Pulsante "Applica al budget" con finestra di conferma: mostra quante righe si sostituiscono e quante si creano. */
export default function ApplyDriverDialog({ plan, disabledReason, onConfirm, title, description, nothingToDoText, children }: ApplyDriverDialogProps) {
  const [open, setOpen] = useState(false)
  const nothingToDo = plan.replacedCount === 0 && plan.createdCount === 0
  const blocked = disabledReason ?? (nothingToDo ? (nothingToDoText ?? 'Non c\'è nulla da applicare: nessun incasso previsto e nessuna riga del driver nel budget.') : undefined)

  return (
    <div className="apply-driver">
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button disabled={blocked !== undefined} aria-describedby={blocked ? 'apply-driver-blocked' : undefined}>
            Applica al budget
          </Button>
        }
        title={title ?? 'Applicare il driver al budget?'}
        description={
          description ??
          `Da ${label(plan.from)} a ${label(plan.to)} le righe del driver ricavi vengono ricalcolate dai giorni previsti, di ogni anno. Le righe di altra origine, comprese quelle manuali, non si toccano.`
        }
        confirmLabel="Applica"
        onConfirm={onConfirm}
      >
        {children}
        <dl className="apply-driver__counts">
          <div>
            <dt>Righe sostituite</dt>
            <dd className="num">{plan.replacedCount}</dd>
          </div>
          <div>
            <dt>Righe create</dt>
            <dd className="num">{plan.createdCount}</dd>
          </div>
        </dl>
        {plan.skippedClosedMonths.length > 0 && (
          <p className="confirm__text">Mesi chiusi, non toccati: {plan.skippedClosedMonths.map(label).join(', ')}.</p>
        )}
      </ConfirmDialog>
      {blocked && (
        <p id="apply-driver-blocked" className="apply-driver__note">
          {blocked}
        </p>
      )}
    </div>
  )
}
