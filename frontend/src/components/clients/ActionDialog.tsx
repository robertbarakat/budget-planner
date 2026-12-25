import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Dialog } from 'radix-ui'
import Button from '../Button.tsx'
import { useFormBusy } from '../Form.tsx'
import FormDialog from '../FormDialog.tsx'
import './clients.css'

export interface ActionDialogProps {
  trigger: ReactNode
  title: ReactNode
  description?: ReactNode
  /** Il contenuto si monta a ogni apertura (quindi riparte compilato con i dati attuali). */
  children: (close: () => void) => ReactNode
}

/** Finestra di modifica aperta da un pulsante; mentre si salva non si chiude. */
export default function ActionDialog({ trigger, title, description, children }: ActionDialogProps) {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => (next || queryClient.isMutating() === 0) && setOpen(next)}
      trigger={trigger}
      title={title}
      description={description}
      className="client-dialog"
    >
      {children(() => setOpen(false))}
    </FormDialog>
  )
}

/** Pulsanti in fondo al modulo: salva (con spinner) e annulla. */
export function DialogActions({ submitLabel, disabled }: { submitLabel: string; disabled?: boolean }) {
  const busy = useFormBusy()
  return (
    <div className="move-dialog__actions">
      <Button type="submit" disabled={disabled}>
        {submitLabel}
      </Button>
      <Dialog.Close asChild>
        <Button variant="secondary" disabled={busy}>
          Annulla
        </Button>
      </Dialog.Close>
    </div>
  )
}
