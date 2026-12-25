import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { RevenueForecast } from 'budget-planner-shared'
import { useLinkForecast } from '../../api/revenue.queries.ts'
import { suggestForecast } from '../../lib/collections.ts'
import Button from '../Button.tsx'
import FormDialog from '../FormDialog.tsx'
import { useSnackbar } from '../Snackbar.tsx'
import ForecastChecklist from './ForecastChecklist.tsx'
import './clients.css'

/** Dopo un'entrata di un cliente con incassi previsti: propone di agganciarla. Si chiude con un tocco. */
export default function LinkForecastDialog({
  transactionId,
  amount,
  forecasts,
  onClose,
}: {
  transactionId: number
  amount: number
  forecasts: readonly RevenueForecast[]
  onClose: () => void
}) {
  const link = useLinkForecast()
  const queryClient = useQueryClient()
  const { showSuccess } = useSnackbar()
  const [selected, setSelected] = useState(() => {
    const suggested = suggestForecast(forecasts, amount)
    return new Set(suggested === null ? [] : [suggested])
  })

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && queryClient.isMutating() === 0 && onClose()}
      title="È un incasso previsto?"
      description="Il movimento è salvato. Se copre un incasso che aspettavi, agganciarlo lo segna come incassato."
      className="client-dialog"
    >
      <ForecastChecklist single legend="Quale incasso previsto è" forecasts={forecasts} selected={selected} onChange={setSelected} />
      <div className="move-dialog__actions">
        <Button
          disabled={selected.size === 0}
          onClick={async () => {
            const [forecastId] = selected
            await link.mutateAsync({ forecastId: forecastId!, transactionId })
            showSuccess('Incasso agganciato al movimento.')
            onClose()
          }}
        >
          Aggancia
        </Button>
        <Button variant="secondary" disabled={link.isPending} onClick={onClose}>
          No, grazie
        </Button>
      </div>
    </FormDialog>
  )
}
