import { useRef, type ReactElement, type ReactNode } from 'react'
import { AlertDialog } from 'radix-ui'
import { useAction } from '../lib/use-action.ts'
import Button from './Button.tsx'
import './ConfirmDialog.css'

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Pulsante che apre la finestra; senza, la apre chi la usa. */
  trigger?: ReactElement
  title: ReactNode
  description: ReactNode
  confirmLabel: string
  /** Azione che cancella dati: pulsante rosso. */
  destructive?: boolean
  /** A buon fine la finestra si chiude; se fallisce resta aperta per riprovare. */
  onConfirm: () => unknown
  /** Il pulsante di conferma non è ancora disponibile (es. mancano dei dati). */
  confirmDisabled?: boolean
  children?: ReactNode
}

/** L'unica finestra di conferma dell'app. Mentre l'azione è in corso non si chiude e non si ripete. */
export default function ConfirmDialog({ open, onOpenChange, trigger, title, description, confirmLabel, destructive, onConfirm, confirmDisabled, children }: ConfirmDialogProps) {
  const [confirm, busy] = useAction(async () => {
    await onConfirm()
    onOpenChange(false)
  })

  // Senza `trigger` Radix non sa dove riportare il fuoco: si ricorda il pulsante che ha aperto la finestra.
  const opener = useRef<Element | null>(null)

  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      {trigger && <AlertDialog.Trigger asChild>{trigger}</AlertDialog.Trigger>}
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="confirm__overlay" />
        <AlertDialog.Content
          className="confirm__dialog"
          onOpenAutoFocus={() => { opener.current = document.activeElement }}
          onCloseAutoFocus={(event) => {
            const back = opener.current
            if (trigger || !(back instanceof HTMLElement) || !back.isConnected) return
            event.preventDefault()
            back.focus()
          }}
        >
          <AlertDialog.Title className="confirm__title">{title}</AlertDialog.Title>
          <AlertDialog.Description className="confirm__text">{description}</AlertDialog.Description>
          {children}
          <div className="confirm__actions">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" disabled={busy}>
                Annulla
              </Button>
            </AlertDialog.Cancel>
            <Button variant={destructive ? 'destructive' : 'primary'} loading={busy} disabled={confirmDisabled} onClick={confirm}>
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
