import { useState } from 'react'
import { Dialog } from 'radix-ui'
import FormDialog from './FormDialog.tsx'
import { useAccounts } from '../api/accounts.queries.ts'
import { usePayF24 } from '../api/tax.queries.ts'
import { planPayment, type PayableDeadline, type TaxRole } from '../lib/f24-pay.ts'
import { formatDate, todayIso } from '../lib/dates.ts'
import Amount from './Amount.tsx'
import Button from './Button.tsx'
import Field from './Field.tsx'
import { useSnackbar } from './Snackbar.tsx'

export interface PayF24DialogProps {
  /** Righe dell'F24 ancora da versare (stessa scadenza). */
  deadlines: readonly PayableDeadline[]
  installmentById: ReadonlyMap<number, { interest: number }>
  itemByRole: ReadonlyMap<TaxRole, number>
  categoryOfItem: ReadonlyMap<number, number>
  dueDate: string
}

/** "Pago": registra in un colpo i movimenti dell'F24 (capitale per riga, interessi per tributo) e li collega alle scadenze. */
export default function PayF24Dialog({ deadlines, installmentById, itemByRole, categoryOfItem, dueDate }: PayF24DialogProps) {
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(todayIso())
  const [accountId, setAccountId] = useState('')
  const accounts = useAccounts()
  const pay = usePayF24()
  const { showSuccess } = useSnackbar()
  const plan = planPayment(deadlines, installmentById, itemByRole, categoryOfItem)
  const total = 'movements' in plan ? plan.movements.reduce((sum, m) => sum + Math.round(m.amount * 100), 0) / 100 : 0

  async function confirm() {
    if (!('movements' in plan) || accountId === '') return
    // Una sola transazione: o tutti i movimenti con il collegamento, o niente. L'errore arriva dalla snackbar.
    const created = await pay.mutateAsync({
      deadlineIds: deadlines.map((d) => d.id),
      date,
      accountId: Number(accountId),
      comment: `F24 ${formatDate(dueDate)}`,
      movements: plan.movements,
    })
    setOpen(false)
    showSuccess(`F24 del ${formatDate(dueDate)} registrato: ${created} movimenti.`)
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setDate(todayIso())
      }}
      trigger={<button type="button" className="text-link text-link--strong" aria-label={`Pago l'F24 del ${formatDate(dueDate)}`}>
          Pago
        </button>}
      title={<>Pago l'F24 del {formatDate(dueDate)}</>}
      description={<>
            {'error' in plan ? (
              plan.error
            ) : (
              <>
                Registro {plan.movements.length} movimenti per <Amount value={total} colored={false} />: capitale di ogni riga e interessi, sulle voci imposta, INPS e interessi. Le righe risultano versate.
              </>
            )}
          </>}
    >
      <Field label="Data del versamento" required>
            {(p) => <input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Conto" required>
            {(p) => (
              <select {...p} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Scegli…</option>
                {(accounts.data ?? []).filter((a) => !a.archived).sort((x, y) => x.name.localeCompare(y.name, 'it')).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <div className="move-dialog__actions">
            <Button onClick={confirm} disabled={'error' in plan || accountId === '' || date === ''}>
              Conferma
            </Button>
            <Dialog.Close asChild>
              <Button variant="secondary">Annulla</Button>
            </Dialog.Close>
          </div>
    </FormDialog>
  )
}
