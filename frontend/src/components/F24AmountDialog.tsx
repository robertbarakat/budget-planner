import { useState } from 'react'
import { Dialog } from 'radix-ui'
import FormDialog from './FormDialog.tsx'
import { useUpdateF24Deadline } from '../api/tax.queries.ts'
import { parseAmount } from '../lib/parse-amount.ts'
import { formatAbsoluteAmount } from '../lib/format-amount.ts'
import Button from './Button.tsx'
import Field from './Field.tsx'
import { useSnackbar } from './Snackbar.tsx'

export interface F24AmountDialogProps {
  id: number
  /** Descrizione della scadenza, per il nome accessibile. */
  label: string
  amount: number
  /** L'importo è fissato a mano: il ricalcolo non lo cambia. */
  manual?: boolean
  /** Importo secondo il calcolo, se c'è. */
  computed?: number | null
}

/** Modifica a mano l'importo di una scadenza F24 non ancora versata. */
export default function F24AmountDialog({ id, label, amount, manual = false, computed = null }: F24AmountDialogProps) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | undefined>()
  const update = useUpdateF24Deadline()
  const { showSuccess } = useSnackbar()

  async function confirm() {
    const value = parseAmount(text)
    if (value === null || value < 0) {
      setError('Inserisci un importo valido, anche zero.')
      return
    }
    await update.mutateAsync({ id, values: { amount: value, is_amount_manual: true } })
    setOpen(false)
    showSuccess('Importo aggiornato.')
  }

  async function backToComputed() {
    const value = computed !== null && computed > 0 ? computed : null
    await update.mutateAsync({ id, values: { is_amount_manual: false, ...(value === null ? {} : { amount: value }) } })
    setOpen(false)
    showSuccess('Importo di nuovo dal calcolo.')
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setText(String(amount).replace('.', ','))
          setError(undefined)
        }
      }}
      trigger={<button type="button" className="text-link text-link--quiet" aria-label={`Modifica importo ${label}`}>
          Modifica importo
        </button>}
      title={<>Importo della scadenza</>}
      description={<>{label}. Il nuovo importo vale al posto del calcolo e il ricalcolo non lo cambia.</>}
    >
      <Field label="Importo (EUR)" error={error} required>
            {(p) => <input {...p} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />}
          </Field>
          {manual && (
            <>
              {computed !== null && <p>Il calcolo dice {formatAbsoluteAmount(computed)}.</p>}
              <Button variant="link" onClick={backToComputed}>
                Torna al calcolo
              </Button>
            </>
          )}
          <div className="move-dialog__actions">
            <Button onClick={confirm}>Salva</Button>
            <Dialog.Close asChild>
              <Button variant="secondary">Annulla</Button>
            </Dialog.Close>
          </div>
    </FormDialog>
  )
}
