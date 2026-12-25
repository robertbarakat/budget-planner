import { useMemo, useState } from 'react'
import { Dialog } from 'radix-ui'
import { eurosToCents, installmentDueDate, splitInstallments, type F24TaxType } from 'budget-planner-shared'
import { useSaveInstallmentPlan } from '../api/tax.queries.ts'
import { formatDate, isValidIsoDate } from '../lib/dates.ts'
import { formatAbsoluteAmount } from '../lib/format-amount.ts'
import { taxTypeLabels } from '../lib/f24-plan.ts'
import { parseAmount } from '../lib/parse-amount.ts'
import Button from './Button.tsx'
import Field from './Field.tsx'
import Form from './Form.tsx'
import FormDialog from './FormDialog.tsx'
import { useSnackbar } from './Snackbar.tsx'
import './InstallmentPlanFormDialog.css'

/** Tributo e anno da rateizzare, con l'importo intero (euro). */
export interface SplitLine {
  taxType: F24TaxType
  referenceYear: number
  total: number
}

export interface SplitPlanDialogProps {
  description: string
  lines: readonly SplitLine[]
  /** Data dell'F24: è quella della prima rata. */
  firstDueDate: string
  /** Rateizzazione esistente da modificare; `paidIds` = rate già versate, non si toccano. */
  edit?: { planId: number; installments: readonly { id: number; number: number; due_date: string; tax_type: F24TaxType; reference_year: number; principal: number; interest: number; is_interest_manual: boolean }[]; paidIds: ReadonlySet<number> }
}

const MAX_COUNT = 120

/** Quota di un tributo in una rata (centesimi). `last`: l'ultima rata pareggia il totale, il capitale non si scrive. */
interface Share {
  line: number
  paid: boolean
  last: boolean
  principal: number
  interest: number
}

const isLine = (r: { tax_type: F24TaxType; reference_year: number }, l: SplitLine) => r.tax_type === l.taxType && r.reference_year === l.referenceYear
/** Una casella: rata e tributo. */
const cell = (number: number, line: number) => `${number}:${line}`
const text = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')

/** "Rateizza": si indica solo il numero di rate; date, capitale di ogni tributo e interessi li calcola l'app e si possono ritoccare. */
export default function SplitPlanDialog({ description, lines, firstDueDate, edit }: SplitPlanDialogProps) {
  const [open, setOpen] = useState(false)
  const [countText, setCountText] = useState('')
  const [dates, setDates] = useState<Record<number, string>>({})
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [interests, setInterests] = useState<Record<string, string>>({})
  const save = useSaveInstallmentPlan()
  const { showSuccess } = useSnackbar()

  const paidRows = useMemo(() => (edit ? edit.installments.filter((i) => edit.paidIds.has(i.id)) : []), [edit])
  const minCount = Math.max(2, ...paidRows.map((i) => i.number))
  const count = Number(countText)
  const countOk = Number.isInteger(count) && count >= minCount && count <= MAX_COUNT

  const plan = useMemo((): { rates: { number: number; shares: Share[] }[] } | { error: string } | null => {
    if (!countOk) return null
    const fixed = lines.map(() => new Map<number, number>())
    for (const [values, isInterest] of [[amounts, false], [interests, true]] as const) {
      for (const [key, value] of Object.entries(values)) {
        const [number, line] = key.split(':').map(Number) as [number, number]
        const amount = parseAmount(value)
        if (amount === null || amount < 0) return { error: `Rata ${number}, ${taxTypeLabels[lines[line]!.taxType]}: scrivi un importo valido.` }
        if (!isInterest) fixed[line]!.set(number, eurosToCents(amount))
      }
    }
    try {
      const rows = splitInstallments({
        count,
        lines: lines.map((l, i) => ({
          taxType: l.taxType,
          referenceYear: l.referenceYear,
          totalCents: eurosToCents(l.total),
          fixedCents: fixed[i]!,
          paidCents: new Map(paidRows.filter((r) => isLine(r, l)).map((r) => [r.number, eurosToCents(Number(r.principal))])),
        })),
      })
      const lastUnpaid = lines.map((l) => {
        for (let n = count; n > 0; n -= 1) if (!paidRows.some((r) => r.number === n && isLine(r, l))) return n
        return 0
      })
      const rates = Array.from({ length: count }, (_, i) => {
        const number = i + 1
        const shares = lines.map((l, line): Share => {
          const paid = paidRows.find((r) => r.number === number && isLine(r, l))
          if (paid) return { line, paid: true, last: false, principal: eurosToCents(Number(paid.principal)), interest: eurosToCents(Number(paid.interest)) }
          const row = rows.find((r) => r.number === number && r.taxType === l.taxType && r.referenceYear === l.referenceYear)
          const typed = interests[cell(number, line)]
          return {
            line,
            paid: false,
            last: number === lastUnpaid[line],
            principal: row?.principalCents ?? 0,
            interest: row ? (typed === undefined ? row.interestCents : eurosToCents(parseAmount(typed)!)) : 0,
          }
        })
        return { number, shares }
      })
      if (rates.some((r) => r.shares.every((s) => s.principal === 0))) return { error: 'Ogni rata deve essere maggiore di zero: riduci gli importi o il numero di rate.' }
      return { rates }
    } catch {
      return { error: paidRows.length > 0 ? 'Con le rate già versate questi importi non tornano: cambia importi o numero di rate.' : "Gli importi superano il totale da rateizzare: l'ultima rata non può scendere sotto zero." }
    }
  }, [countOk, count, amounts, interests, lines, paidRows])

  const dateOf = (number: number) => dates[number] ?? installmentDueDate(firstDueDate, number)
  // Con un errore restano a schermo le ultime rate valide: la casella da correggere non sparisce.
  const [lastRates, setLastRates] = useState<{ number: number; shares: Share[] }[]>([])
  if (plan && 'rates' in plan && plan.rates !== lastRates) setLastRates(plan.rates)
  const valid = plan !== null && 'rates' in plan
  const preview = plan === null ? [] : 'rates' in plan ? plan.rates : lastRates.length === count ? lastRates : []
  const error = plan && 'error' in plan ? plan.error : undefined
  const total = lines.reduce((s, l) => s + eurosToCents(l.total), 0)
  const interest = preview.reduce((s, r) => s + r.shares.reduce((t, x) => t + x.interest, 0), 0)
  const isPaid = (shares: readonly Share[]) => shares.every((s) => s.paid || s.principal === 0)
  const datesOk = preview.every((r) => isValidIsoDate(dateOf(r.number)))

  async function submit() {
    if (!plan || !('rates' in plan) || !datesOk) return
    await save.mutateAsync({
      planId: edit?.planId ?? null,
      description,
      lines: lines.map((l) => ({
        taxType: l.taxType,
        referenceYear: l.referenceYear,
        quota: Math.max(1, Math.floor(eurosToCents(l.total) / count)) / 100,
        lastNumber: null,
        total: l.total,
      })),
      // Le rate versate restano nell'elenco (il database non le tocca), così non risultano tolte.
      rows: plan.rates.flatMap(({ number, shares }) =>
        shares
          .filter((s) => s.principal > 0)
          .map((s) => ({
            number,
            dueDate: dateOf(number),
            taxType: lines[s.line]!.taxType,
            referenceYear: lines[s.line]!.referenceYear,
            principal: s.principal / 100,
            interest: s.interest / 100,
            interestManual: interests[cell(number, s.line)] !== undefined,
          })),
      ),
    })
    setOpen(false)
    showSuccess(edit ? 'Rateizzazione aggiornata.' : `F24 diviso in ${count} rate.`)
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) return
        const saved = edit?.installments ?? []
        const last = Math.max(0, ...saved.map((i) => i.number))
        setCountText(last > 0 ? String(last) : '')
        setDates(Object.fromEntries(saved.map((i) => [i.number, i.due_date])))
        // Riaprendo si ritrovano gli importi scritti a mano: solo quelli diversi dal calcolo.
        const equal = last > 0 ? splitInstallments({ count: last, lines: lines.map((l) => ({ taxType: l.taxType, referenceYear: l.referenceYear, totalCents: eurosToCents(l.total) })) }) : []
        const typedAmounts: Record<string, string> = {}
        const typedInterests: Record<string, string> = {}
        for (const r of saved) {
          const line = lines.findIndex((l) => isLine(r, l))
          if (line < 0 || edit?.paidIds.has(r.id)) continue
          const principal = eurosToCents(Number(r.principal))
          const interest = eurosToCents(Number(r.interest))
          const share = equal.find((e) => e.number === r.number && e.taxType === r.tax_type && e.referenceYear === r.reference_year)
          if (r.number < last && principal !== share?.principalCents) typedAmounts[cell(r.number, line)] = text(principal)
          if (r.is_interest_manual) typedInterests[cell(r.number, line)] = text(interest)
        }
        setAmounts(typedAmounts)
        setInterests(typedInterests)
      }}
      className="installment-form"
      trigger={
        <button type="button" className="text-link" aria-label={edit ? `Modifica ${description}` : `Rateizza l'F24 del ${formatDate(firstDueDate)}`}>
          {edit ? 'Modifica' : 'Rateizza'}
        </button>
      }
      title={edit ? 'Modifica rateizzazione' : <>Rateizza l'F24 del {formatDate(firstDueDate)}</>}
      description={
        <>
          {formatAbsoluteAmount(total / 100)}: {lines.map((l) => `${taxTypeLabels[l.taxType]} ${l.referenceYear}`).join(', ')}. {edit ? 'Le rate già versate non cambiano.' : "L'importo intero esce dal calendario e restano le rate."}
        </>
      }
    >
      <Form className="installment-form__fields" onSubmit={submit}>
        <Field
          label="Numero di rate"
          error={countText !== '' && !countOk ? `Il numero di rate deve essere tra ${minCount} e ${MAX_COUNT}.` : undefined}
          required
        >
          {(p) => (
            <input
              {...p}
              inputMode="numeric"
              autoComplete="off"
              value={countText}
              onChange={(e) => {
                setCountText(e.target.value)
                setAmounts({})
                setInterests({})
              }}
            />
          )}
        </Field>
        {error && <p role="alert" className="installment-form__error">{error}</p>}
        {preview.length > 0 && (
          <table className="installment-form__preview installment-form__preview--split">
            <caption>Rate: l'ultima pareggia il totale</caption>
            <thead>
              <tr>
                <th scope="col">Rata</th>
                <th scope="col">Capitale</th>
                <th scope="col">Interessi</th>
              </tr>
            </thead>
            {preview.map((r) => (
              <tbody key={r.number}>
                <tr className="installment-form__rate">
                  <th scope="rowgroup" colSpan={2}>
                    <span className="installment-form__date">
                      {r.number}
                      {isPaid(r.shares) ? (
                        <span className="installment-form__paid">{formatDate(dateOf(r.number))} versata</span>
                      ) : (
                        <input
                          type="date"
                          aria-label={`Data della rata ${r.number}`}
                          aria-invalid={!isValidIsoDate(dateOf(r.number)) || undefined}
                          value={dateOf(r.number)}
                          onChange={(e) => setDates((d) => ({ ...d, [r.number]: e.target.value }))}
                        />
                      )}
                    </span>
                  </th>
                  <td><span className="installment-form__rate-label">Totale</span>{formatAbsoluteAmount(r.shares.reduce((s, x) => s + x.principal + x.interest, 0) / 100)}</td>
                </tr>
                {r.shares.map((s) => {
                  const line = lines[s.line]!
                  const key = cell(r.number, s.line)
                  const label = `${taxTypeLabels[line.taxType]} ${line.referenceYear}, rata ${r.number}`
                  return (
                    <tr key={key}>
                      <th scope="row">
                        {taxTypeLabels[line.taxType]} {line.referenceYear}
                      </th>
                      <td>
                        {s.paid || s.last ? (
                          formatAbsoluteAmount(s.principal / 100)
                        ) : (
                          <input
                            inputMode="decimal"
                            autoComplete="off"
                            aria-label={`Capitale: ${label}`}
                            value={amounts[key] ?? text(s.principal)}
                            onChange={(e) => setAmounts((a) => ({ ...a, [key]: e.target.value }))}
                          />
                        )}
                      </td>
                      <td>
                        {s.paid ? (
                          formatAbsoluteAmount(s.interest / 100)
                        ) : (
                          <input
                            inputMode="decimal"
                            autoComplete="off"
                            aria-label={`Interessi: ${label}`}
                            value={interests[key] ?? text(s.interest)}
                            onChange={(e) => setInterests((a) => ({ ...a, [key]: e.target.value }))}
                          />
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
            <tfoot>
              <tr>
                <th scope="row">Totale</th>
                <td>{formatAbsoluteAmount(total / 100)}</td>
                <td>{formatAbsoluteAmount(interest / 100)}</td>
              </tr>
            </tfoot>
          </table>
        )}
        {preview.length > 0 && !datesOk && <p role="alert" className="installment-form__error">Ogni rata deve avere una data.</p>}
        {Object.keys(amounts).length + Object.keys(interests).length > 0 && (
          <Button
            variant="link"
            onClick={() => {
              setAmounts({})
              setInterests({})
            }}
          >
            Torna al calcolo
          </Button>
        )}
        <div className="move-dialog__actions">
          <Button type="submit" loading={save.isPending} disabled={!valid || !datesOk}>
            {edit ? 'Salva' : 'Conferma'}
          </Button>
          <Dialog.Close asChild>
            <Button variant="secondary">Annulla</Button>
          </Dialog.Close>
        </div>
      </Form>
    </FormDialog>
  )
}
