import { useState } from 'react'
import { Dialog } from 'radix-ui'
import { installmentInterestBasisPoints } from 'budget-planner-shared'
import FormDialog from './FormDialog.tsx'
import { useEditInstallmentRate } from '../api/tax.queries.ts'
import { formatAbsoluteAmount } from '../lib/format-amount.ts'
import { formatDate } from '../lib/dates.ts'
import { parseAmount } from '../lib/parse-amount.ts'
import Button from './Button.tsx'
import Field from './Field.tsx'
import Form from './Form.tsx'
import { useSnackbar } from './Snackbar.tsx'
import './MoveDialog.css'
import './F24RateDialog.css'

/** Una riga (tributo e anno) della rata. */
export interface RateRow {
  id: number
  label: string
  principal: number
  interest: number
  interestManual: boolean
  paid: boolean
}

interface Draft {
  principal: string
  interest: string
  manual: boolean
}

const text = (n: number) => n.toFixed(2).replace('.', ',')
const cents = (n: number) => Math.round(n * 100)
/** Interessi di oggi sul capitale della rata numero `number`. */
const computedInterest = (principal: number, number: number) => Math.round((cents(principal) * installmentInterestBasisPoints(number)) / 10000) / 100

/** Modifica di una rata non versata: capitale per tributo, interessi calcolati o scritti a mano. */
export default function F24RateDialog({ label, number, dueDate, rows }: { label: string; number: number; dueDate: string; rows: RateRow[] }) {
  const [open, setOpen] = useState(false)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [error, setError] = useState<string>()
  const save = useEditInstallmentRate()
  const { showSuccess } = useSnackbar()

  const values = rows.map((row, i) => {
    const draft = drafts[i]
    const principal = row.paid || !draft ? row.principal : parseAmount(draft.principal)
    const interest = row.paid || !draft ? row.interest : parseAmount(draft.interest)
    return { principal, interest, total: principal === null || interest === null ? null : (cents(principal) + cents(interest)) / 100 }
  })
  const total = values.reduce((sum, v) => sum + cents(v.total ?? 0), 0) / 100

  const change = (i: number, patch: Partial<Draft>) => {
    setError(undefined)
    setDrafts((old) => old.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  }

  function changePrincipal(i: number, value: string) {
    const principal = parseAmount(value)
    const follows = !drafts[i]!.manual && principal !== null && principal >= 0
    change(i, { principal: value, ...(follows ? { interest: text(computedInterest(principal, number)) } : {}) })
  }

  async function submit() {
    if (values.some((v) => v.principal === null || v.interest === null || v.principal < 0 || v.interest < 0 || v.total === 0)) {
      setError('Controlla gli importi: capitale e interessi non possono essere negativi, il totale di riga deve essere più di zero.')
      return
    }
    const changed = rows.flatMap((row, i) => {
      const v = values[i]!
      const manual = drafts[i]!.manual
      const same = cents(v.principal!) === cents(row.principal) && cents(v.interest!) === cents(row.interest) && manual === row.interestManual
      return row.paid || same ? [] : [{ id: row.id, principal: v.principal!, interest: v.interest!, interestManual: manual }]
    })
    if (changed.length > 0) {
      await save.mutateAsync(changed)
      showSuccess('Rata aggiornata.')
    }
    setOpen(false)
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setDrafts(rows.map((r) => ({ principal: text(r.principal), interest: text(r.interest), manual: r.interestManual })))
          setError(undefined)
        }
      }}
      trigger={<button type="button" className="text-link text-link--quiet" aria-label={`Modifica importo ${label}`}>
          Modifica importo
        </button>}
      title={`Rata ${number} del ${formatDate(dueDate)}`}
      description="Scrivi il capitale: gli interessi si calcolano da soli, e puoi cambiarli."
    >
      <Form className="rate-form" onSubmit={submit}>
        {rows.map((row, i) => {
          const draft = drafts[i]
          if (!draft) return null
          const computed = computedInterest(values[i]!.principal ?? 0, number)
          return (
            <fieldset key={row.id} className="rate-form__row">
              <legend>{row.label}</legend>
              {row.paid ? (
                <p>Versata: {formatAbsoluteAmount(values[i]!.total!)}</p>
              ) : (
                <>
                  <div className="rate-form__fields">
                    <Field label="Capitale (€)" required>
                      {(p) => <input {...p} inputMode="decimal" autoComplete="off" value={draft.principal} onChange={(e) => changePrincipal(i, e.target.value)} />}
                    </Field>
                    <Field label="Interessi (€)" required>
                      {(p) => <input {...p} inputMode="decimal" autoComplete="off" value={draft.interest} onChange={(e) => change(i, { interest: e.target.value, manual: true })} />}
                    </Field>
                  </div>
                  {draft.manual && (
                    <p className="rate-form__manual">
                      Interessi scritti a mano: il calcolo dice {formatAbsoluteAmount(computed)}.{' '}
                      <Button variant="link" onClick={() => change(i, { interest: text(computed), manual: false })}>Torna al calcolo</Button>
                    </p>
                  )}
                  <p className="rate-form__total">
                    <span>Totale riga</span>
                    <strong className="num">{values[i]!.total === null ? '—' : formatAbsoluteAmount(values[i]!.total!)}</strong>
                  </p>
                </>
              )}
            </fieldset>
          )
        })}
        <p className="rate-form__total">
          <span>Totale rata</span>
          <strong className="num">{formatAbsoluteAmount(total)}</strong>
        </p>
        {error && <p className="rate-form__error" role="alert">{error}</p>}
        <div className="move-dialog__actions">
          <Button type="submit" loading={save.isPending}>Salva</Button>
          <Dialog.Close asChild>
            <Button variant="secondary">Annulla</Button>
          </Dialog.Close>
        </div>
      </Form>
    </FormDialog>
  )
}
