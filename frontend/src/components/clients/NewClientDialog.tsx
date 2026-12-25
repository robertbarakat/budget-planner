import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useCreateClient } from '../../api/revenue.queries.ts'
import { isValidIsoDate } from '../../lib/dates.ts'
import { parseAmount } from '../../lib/parse-amount.ts'
import { paths } from '../../paths.ts'
import Button from '../Button.tsx'
import Field from '../Field.tsx'
import Form from '../Form.tsx'
import { useSnackbar } from '../Snackbar.tsx'
import ActionDialog, { DialogActions } from './ActionDialog.tsx'

function NewClientForm({ onDone }: { onDone: () => void }) {
  const create = useCreateClient()
  const navigate = useNavigate()
  const { showSuccess } = useSnackbar()
  const [name, setName] = useState('')
  const [rateText, setRateText] = useState('')
  const [until, setUntil] = useState('')
  const [errors, setErrors] = useState<{ name?: string; rate?: string; until?: string }>({})

  async function submit() {
    const rate = rateText.trim() === '' ? null : parseAmount(rateText)
    const next = {
      name: name.trim() === '' ? 'Scrivi il nome del cliente.' : undefined,
      rate: rateText.trim() !== '' && (rate === null || rate < 0) ? 'Scrivi un importo valido, per esempio 280.' : undefined,
      until: until !== '' && !isValidIsoDate(until) ? 'Scegli una data valida.' : undefined,
    }
    setErrors(next)
    if (next.name || next.rate || next.until) return
    const id = await create.mutateAsync({ name: name.trim(), usualDailyRate: rate, activeUntil: until || null })
    showSuccess('Cliente creato.')
    onDone()
    await navigate(paths.client(id))
  }

  return (
    <Form className="client-form" onSubmit={submit}>
      <Field label="Nome" required error={errors.name}>
        {(p) => <input {...p} type="text" autoComplete="off" value={name} onChange={(e) => { setName(e.target.value); setErrors({}) }} />}
      </Field>
      <Field label="Tariffa giornaliera abituale (€)" help="Facoltativa." error={errors.rate}>
        {(p) => <input {...p} type="text" inputMode="decimal" autoComplete="off" value={rateText} onChange={(e) => { setRateText(e.target.value); setErrors({}) }} />}
      </Field>
      <Field label="Fine contratto" help="Facoltativa." error={errors.until}>
        {(p) => <input {...p} type="date" value={until} onChange={(e) => { setUntil(e.target.value); setErrors({}) }} />}
      </Field>
      <DialogActions submitLabel="Crea cliente" />
    </Form>
  )
}

export default function NewClientDialog() {
  return (
    <ActionDialog
      trigger={<Button className="client-new">Nuovo cliente</Button>}
      title="Nuovo cliente"
      description="Lo trovi anche tra le voci di entrata del Budget, con una categoria dello stesso nome."
    >
      {(close) => <NewClientForm onDone={close} />}
    </ActionDialog>
  )
}
