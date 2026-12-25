import { useState } from 'react'
import { Dialog } from 'radix-ui'
import { useApplyCredit, useSaveCreditAmount } from '../../api/tax.queries.ts'
import { formatDate } from '../../lib/dates.ts'
import { formatAbsoluteAmount } from '../../lib/format-amount.ts'
import { differs } from '../../lib/differs.ts'
import { parseAmount } from '../../lib/parse-amount.ts'
import { planCredit, type CreditPosition } from '../../lib/tax-chain.ts'
import type { TaxKind } from '../../lib/tax-summary.ts'
import type { TaxSummaryState } from '../../pages/use-tax-summary.ts'
import Amount from '../Amount.tsx'
import Button from '../Button.tsx'
import Field from '../Field.tsx'
import Form from '../Form.tsx'
import FormDialog from '../FormDialog.tsx'
import ProvisionalBadge from './ProvisionalBadge.tsx'
import { useSnackbar } from '../Snackbar.tsx'
import '../MoveDialog.css'
import './TaxCreditSection.css'

const KINDS: { kind: TaxKind; db: 'inps' | 'substitute_tax'; title: string }[] = [
  { kind: 'inps', db: 'inps', title: 'INPS versata in eccesso' },
  { kind: 'substituteTax', db: 'substitute_tax', title: 'Imposta versata in eccesso' },
]

const text = (n: number) => n.toFixed(2).replace('.', ',')
const cents = (n: number) => Math.round(n * 100)

/** Scrive a mano l'importo del credito, o torna al calcolo. */
function CreditAmountDialog({ year, db, title, available, computed, manual, used }: { year: number; db: 'inps' | 'substitute_tax'; title: string; available: number; computed: number; manual: boolean; used: number }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string>()
  const save = useSaveCreditAmount()
  const { showSuccess } = useSnackbar()

  async function store(amount: number | null) {
    if (cents(amount ?? computed) < cents(used)) {
      setError(`Hai già scalato ${formatAbsoluteAmount(used)}: l'importo non può essere più basso.`)
      return
    }
    await save.mutateAsync([year, db, amount])
    setOpen(false)
    showSuccess(amount === null ? 'Importo di nuovo dal calcolo.' : 'Importo aggiornato.')
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setValue(text(available))
          setError(undefined)
        }
      }}
      trigger={<Button variant="link" aria-label={`Modifica importo: ${title}`}>Modifica importo</Button>}
      title={title}
      description={<>Il calcolo dice {formatAbsoluteAmount(computed)}. Se il commercialista indica un'altra cifra, scrivila: vale la tua.</>}
    >
      <Form
        className="tax-credit__form"
        onSubmit={() => {
          const amount = parseAmount(value)
          if (amount === null || amount < 0) {
            setError('Scrivi un importo valido, zero per non usarlo.')
            return
          }
          return store(amount)
        }}
      >
        <Field label="Importo (€)" error={error} required>
          {(p) => <input {...p} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => { setValue(e.target.value); setError(undefined) }} />}
        </Field>
        {manual && (
          <Button variant="link" onClick={() => store(null)}>
            Torna al calcolo
          </Button>
        )}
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

function Position({ label, date, position }: { label: string; date: string; position: CreditPosition }) {
  return (
    <div className="tax-credit__position">
      <dt>
        {label}, {formatDate(date)}
      </dt>
      <dd>
        {position.locked && position.used === 0 ? (
          <span>resta {formatAbsoluteAmount(position.before)} ({position.locked})</span>
        ) : (
          <span>
            da {formatAbsoluteAmount(position.before)} a <strong>{formatAbsoluteAmount(position.after)}</strong>
          </span>
        )}
      </dd>
    </div>
  )
}

/** "Scala dal prossimo acconto": l'importo è già compilato con il credito rimasto; si vede come cambiano gli acconti prima di confermare. */
function ApplyCreditDialog({ state, kind, db, title, left }: { state: TaxSummaryState; kind: TaxKind; db: 'inps' | 'substitute_tax'; title: string; left: number }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const apply = useApplyCredit()
  const { showSuccess } = useSnackbar()
  const tax = state.tax!
  const amount = parseAmount(value)
  const applied = tax.credit[kind].applied
  const valid = amount !== null && amount > 0 && cents(amount) <= cents(left)
  const plan = planCredit(tax, kind, valid ? amount : 0, state.deadlines, state.installments)
  const usable = plan.first.used + plan.second.used
  const dates = [tax.parameters.firstAdvanceDueDate, tax.parameters.secondAdvanceDueDate] as const

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setValue(text(left))
      }}
      trigger={<Button variant="link" aria-label={`Scala dal prossimo acconto: ${title}`}>Scala dal prossimo acconto</Button>}
      title={`Scala: ${title}`}
      description={<>Togli questo importo dal prossimo acconto {tax.year}; se non basta, dal successivo.</>}
    >
      <Form
        className="tax-credit__form"
        onSubmit={async () => {
          if (!valid || usable === 0) return
          await apply.mutateAsync({
            year: tax.year,
            tax: db,
            // Si salva il totale scalato: quello di prima più quello di adesso.
            first: (cents(applied.first) + cents(plan.first.used)) / 100,
            second: (cents(applied.second) + cents(plan.second.used)) / 100,
            deadlines: [plan.first, plan.second].flatMap((p, i) => (p.locked ? [] : [{ dueDate: dates[i]!, amount: p.after }])),
          })
          setOpen(false)
          showSuccess('Credito scalato.')
        }}
      >
        <Field label="Importo da scalare (€)" error={valid ? undefined : `Scrivi un importo tra 0,01 e ${text(left)}.`} required>
          {(p) => <input {...p} inputMode="decimal" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />}
        </Field>
        <dl className="tax-credit__preview">
          <Position label="Primo acconto" date={dates[0]} position={plan.first} />
          <Position label="Secondo acconto" date={dates[1]} position={plan.second} />
        </dl>
        {valid && plan.left > 0 && <p>Restano {formatAbsoluteAmount(plan.left)} di credito, da scalare più avanti.</p>}
        <p className="tax-credit__note">Come compensare lo conferma il commercialista.</p>
        <div className="move-dialog__actions">
          <Button type="submit" loading={apply.isPending} disabled={!valid || usable === 0}>Conferma</Button>
          <Dialog.Close asChild>
            <Button variant="secondary">Annulla</Button>
          </Dialog.Close>
        </div>
      </Form>
    </FormDialog>
  )
}

/** Credito dell'anno prima: due voci separate, applicate solo quando l'utente preme "Scala dal prossimo acconto". */
export default function TaxCreditSection({ state }: { state: TaxSummaryState }) {
  const tax = state.tax
  if (!tax || !state.previous) return null
  const visible = KINDS.filter(({ kind }) => {
    const credit = tax.credit[kind]
    return credit.available > 0 || credit.manual !== null || credit.applied.first + credit.applied.second > 0
  })
  if (visible.length === 0) return null
  const previousYear = tax.year - 1

  return (
    <section className="tax-credit" aria-label={`Versato in eccesso nel ${previousYear}`}>
      <h2>Versato in eccesso nel {previousYear}</h2>
      {!state.previousYearClosed ? (
        <p className="tax-page__note">Il credito si vede e si scala dopo aver chiuso dicembre {previousYear}.</p>
      ) : (
        visible.map((item) => {
          const credit = tax.credit[item.kind]
          const used = Math.round((credit.applied.first + credit.applied.second) * 100) / 100
          const left = Math.round((credit.available - used) * 100) / 100
          return (
            <div key={item.kind} className="tax-page__advance tax-credit__item">
              <h3>{item.title}</h3>
              <span className="tax-page__value">
                <Amount value={credit.available} colored={false} /> <ProvisionalBadge year={previousYear} />
              </span>
              {credit.manual !== null && differs(credit.manual, credit.computed) && <span className="tax-page__why">Scritto a mano: il calcolo dice {formatAbsoluteAmount(credit.computed)}.</span>}
              <span className="tax-page__why">
                {used > 0
                  ? `Scalati ${formatAbsoluteAmount(used)} dagli acconti ${tax.year}${left > 0 ? `; restano ${formatAbsoluteAmount(left)}` : ''}.`
                  : 'Non ancora scalato: gli acconti sono interi.'}
              </span>
              <div className="tax-credit__actions">
                {left > 0 && <ApplyCreditDialog state={state} kind={item.kind} db={item.db} title={item.title} left={left} />}
                <CreditAmountDialog year={tax.year} db={item.db} title={item.title} available={credit.available} computed={credit.computed} manual={credit.manual !== null} used={used} />
              </div>
            </div>
          )
        })
      )}
    </section>
  )
}
