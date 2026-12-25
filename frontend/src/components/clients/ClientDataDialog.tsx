import { useState } from 'react'
import type { BudgetItem, Client } from 'budget-planner-shared'
import { useUpdateBudgetItem } from '../../api/classification.queries.ts'
import { useSaveClient } from '../../api/revenue.queries.ts'
import { emailWarning, taxCodeWarning, vatNumberWarning } from '../../lib/collections.ts'
import { isValidIsoDate } from '../../lib/dates.ts'
import { parseAmount } from '../../lib/parse-amount.ts'
import Button from '../Button.tsx'
import Field from '../Field.tsx'
import Form from '../Form.tsx'
import { useSnackbar } from '../Snackbar.tsx'
import ActionDialog, { DialogActions } from './ActionDialog.tsx'

const TEXT_FIELDS = [
  { key: 'legal_name', label: 'Ragione sociale', type: 'text', mode: undefined, warning: undefined },
  { key: 'vat_number', label: 'Partita IVA', type: 'text', mode: 'numeric', warning: vatNumberWarning },
  { key: 'tax_code', label: 'Codice fiscale', type: 'text', mode: undefined, warning: taxCodeWarning },
  { key: 'address', label: 'Indirizzo', type: 'text', mode: undefined, warning: undefined },
  { key: 'email', label: 'Email', type: 'email', mode: 'email', warning: emailWarning },
  { key: 'phone', label: 'Telefono', type: 'tel', mode: 'tel', warning: undefined },
] as const

type TextKey = (typeof TEXT_FIELDS)[number]['key'] | 'notes'

function ClientDataForm({ item, card, onDone }: { item: BudgetItem; card: Client | undefined; onDone: () => void }) {
  const save = useSaveClient()
  const rename = useUpdateBudgetItem()
  const { showSuccess } = useSnackbar()
  const [name, setName] = useState(item.name)
  const [texts, setTexts] = useState<Record<TextKey, string>>(() => ({
    legal_name: card?.legal_name ?? '',
    vat_number: card?.vat_number ?? '',
    tax_code: card?.tax_code ?? '',
    address: card?.address ?? '',
    email: card?.email ?? '',
    phone: card?.phone ?? '',
    notes: card?.notes ?? '',
  }))
  const [rateText, setRateText] = useState(card?.usual_daily_rate == null ? '' : String(card.usual_daily_rate).replace('.', ','))
  const [until, setUntil] = useState(card?.active_until ?? '')
  const [errors, setErrors] = useState<{ name?: string; rate?: string; until?: string }>({})
  const set = (key: TextKey, value: string) => setTexts((current) => ({ ...current, [key]: value }))

  async function submit() {
    const rate = rateText.trim() === '' ? null : parseAmount(rateText)
    const next = {
      name: name.trim() === '' ? 'Scrivi il nome del cliente.' : undefined,
      rate: rateText.trim() !== '' && (rate === null || rate < 0) ? 'Scrivi un importo valido, per esempio 280.' : undefined,
      until: until !== '' && !isValidIsoDate(until) ? 'Scegli una data valida.' : undefined,
    }
    setErrors(next)
    if (next.name || next.rate || next.until) return
    // Il nome sta solo sulla voce di budget; il resto sulla scheda (creata qui se non c'è ancora).
    if (name.trim() !== item.name) await rename.mutateAsync({ id: item.id, values: { name: name.trim() } })
    const trimmed = Object.fromEntries(Object.entries(texts).map(([key, value]) => [key, value.trim() || null]))
    await save.mutateAsync({ budget_item_id: item.id, ...trimmed, usual_daily_rate: rate, active_until: until || null })
    showSuccess('Dati del cliente salvati.')
    onDone()
  }

  return (
    <Form className="client-form" onSubmit={submit}>
      <Field label="Nome" required error={errors.name}>
        {(p) => <input {...p} type="text" autoComplete="off" value={name} onChange={(e) => { setName(e.target.value); setErrors({}) }} />}
      </Field>
      <Field label="Tariffa giornaliera abituale (€)" error={errors.rate}>
        {(p) => <input {...p} type="text" inputMode="decimal" autoComplete="off" value={rateText} onChange={(e) => { setRateText(e.target.value); setErrors({}) }} />}
      </Field>
      <Field label="Fine contratto" error={errors.until}>
        {(p) => <input {...p} type="date" value={until} onChange={(e) => { setUntil(e.target.value); setErrors({}) }} />}
      </Field>
      {TEXT_FIELDS.map((field) => (
        <Field key={field.key} label={field.label} help={field.warning?.(texts[field.key])}>
          {(p) => (
            <input {...p} type={field.type} inputMode={field.mode} autoComplete="off" value={texts[field.key]} onChange={(e) => set(field.key, e.target.value)} />
          )}
        </Field>
      ))}
      <Field label="Note">{(p) => <textarea {...p} rows={3} value={texts.notes} onChange={(e) => set('notes', e.target.value)} />}</Field>
      <DialogActions submitLabel="Salva" />
    </Form>
  )
}

export default function ClientDataDialog({ item, card }: { item: BudgetItem; card: Client | undefined }) {
  return (
    <ActionDialog trigger={<Button variant="secondary">Modifica dati</Button>} title={`Dati di ${item.name}`} description="È obbligatorio solo il nome.">
      {(close) => <ClientDataForm item={item} card={card} onDone={close} />}
    </ActionDialog>
  )
}
