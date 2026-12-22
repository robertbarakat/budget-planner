import { useState, type ReactNode } from 'react'
import { Dialog } from 'radix-ui'
import Button from './Button.tsx'
import Field from './Field.tsx'
import './MoveDialog.css'

export interface MoveOption {
  id: number
  name: string
}

export interface MoveOptionGroup {
  /** Titolo del gruppo di scelte; senza, le scelte stanno in un elenco semplice. */
  label?: string
  options: MoveOption[]
}

export interface MoveDialogProps {
  title: string
  /** Cosa si sposta e cosa lo segue. */
  description: ReactNode
  /** Etichetta della scelta, es. "Nuovo gruppo". */
  fieldLabel: string
  groups: MoveOptionGroup[]
  /** Avvisi che dipendono dalla destinazione scelta. */
  notice?: (id: number) => ReactNode
  /** Se presente lo spostamento non è possibile: si mostra il motivo al posto della scelta. */
  blocked?: string
  onConfirm: (id: number) => Promise<unknown>
  onClose: () => void
}

/** Finestra per spostare un elemento: scelta della destinazione e conferma. Si monta quando serve. */
export default function MoveDialog({ title, description, fieldLabel, groups, notice, blocked, onConfirm, onClose }: MoveDialogProps) {
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)

  async function confirm() {
    setBusy(true)
    try {
      await onConfirm(Number(target))
      onClose()
    } catch {
      // L'errore arriva dalla snackbar; la finestra resta aperta per riprovare.
      setBusy(false)
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="move-dialog__overlay" />
        <Dialog.Content className="move-dialog">
          <Dialog.Title className="move-dialog__title">{title}</Dialog.Title>
          <Dialog.Description className="move-dialog__text">{description}</Dialog.Description>
          {blocked ? (
            <p className="move-dialog__notice">{blocked}</p>
          ) : (
            <Field label={fieldLabel} required>
              {(p) => (
                <select {...p} value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">Scegli…</option>
                  {groups.map((group) => {
                    const options = group.options.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))
                    return group.label ? (
                      <optgroup key={group.label} label={group.label}>
                        {options}
                      </optgroup>
                    ) : (
                      options
                    )
                  })}
                </select>
              )}
            </Field>
          )}
          <div role="status">{target && notice?.(Number(target))}</div>
          <div className="move-dialog__actions">
            {!blocked && (
              <Button onClick={confirm} loading={busy} disabled={!target}>
                Sposta
              </Button>
            )}
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Annulla
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
