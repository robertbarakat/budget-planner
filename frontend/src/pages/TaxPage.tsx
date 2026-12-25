import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import Amount from '../components/Amount.tsx'
import ProvisionalBadge from '../components/tax/ProvisionalBadge.tsx'
import { minWidthQuery } from '../styles/breakpoints.ts'
import { useMediaQuery } from '../lib/use-media-query.ts'
import TaxNav from '../components/TaxNav.tsx'
import YearSelector from '../components/YearSelector.tsx'
import type { TaxLine } from '../lib/tax-summary.ts'
import type { BalanceState, ChainDeadline, ChainInstallment, YearTax } from '../lib/tax-chain.ts'
import { formatAbsoluteAmount } from '../lib/format-amount.ts'
import { differs } from '../lib/differs.ts'
import TaxCreditSection from '../components/tax/TaxCreditSection.tsx'
import { paths } from '../paths.ts'
import { useTaxSummary } from './use-tax-summary.ts'
import './TaxPage.css'
import { formatDate } from '../lib/dates.ts'
import LoadState from '../components/LoadState.tsx'
import { paidInYear } from '../lib/paid-in-year.ts'

type TaxKey = 'substituteTax' | 'inps'
const TAXES: readonly { key: TaxKey; type: 'substitute_tax' | 'inps'; label: string; short: string }[] = [
  { key: 'substituteTax', type: 'substitute_tax', label: 'Imposta sostitutiva', short: 'Imposta' },
  { key: 'inps', type: 'inps', label: 'INPS', short: 'INPS' },
]

function Value({ amount }: { amount: number | null }) {
  return <span className="tax-page__value">{amount === null ? '—' : <Amount value={amount} colored={false} />}</span>
}

/** Cifra che entra nel calcolo: nella colonna di ogni tassa a cui serve, allineata alle righe sotto. */
function Shared({ label, amount, taxes = ['substituteTax', 'inps'] }: { label: string; amount: number; taxes?: readonly TaxKey[] }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      {TAXES.map((t) => <td key={t.key}>{taxes.includes(t.key) && <Value amount={amount} />}</td>)}
    </tr>
  )
}

/** Spiegazioni sotto una riga della tabella, una per tributo. */
function Notes({ notes }: { notes: readonly { short: string; text: ReactNode }[] }) {
  const shown = notes.filter((n) => n.text !== null && n.text !== '')
  if (shown.length === 0) return null
  return (
    <tr className="tax-table__notes">
      <td colSpan={3}>
        {shown.map((n) => (
          <p key={n.short} className="tax-page__why">
            <strong>{n.short}:</strong> {n.text}
          </p>
        ))}
      </td>
    </tr>
  )
}

/** Saldo: quello già deciso nel calendario vince; il calcolo resta visibile accanto. */
function manualBalanceNote(state: BalanceState): string {
  const amount = state.saved ?? state.computed
  return state.manual && state.computed !== null && amount !== null && differs(amount, state.computed) ? `Scritto a mano: il calcolo dice ${formatAbsoluteAmount(state.computed)}.` : ''
}

function balanceNote(state: BalanceState, excess: number, year: number): ReactNode {
  const manual = manualBalanceNote(state)
  if (excess <= 0) return manual
  return (
    <>
      {manual} Versato in eccesso, stima: {formatAbsoluteAmount(excess)}. <ProvisionalBadge year={year} />
    </>
  )
}

/** Telefono: una riga con etichetta a sinistra, cifra a destra e nota sotto. */
function Row({ label, detail, amount, note, forecast = false }: { label: ReactNode; detail?: string; amount: number | null; note?: string; forecast?: boolean }) {
  return (
    <div className={forecast ? 'tax-page__row tax-page__row--forecast' : 'tax-page__row'}>
      <dt>
        {label}
        {detail && <span className="tax-page__why">{detail}</span>}
      </dt>
      <dd><Value amount={amount} /></dd>
      {note && <dd className="tax-page__why tax-page__row-note">{note}</dd>}
    </div>
  )
}

function lineNote(line: TaxLine, manual: boolean): string {
  const differsFromComputed = manual && line.computed !== null && line.amount !== null && differs(line.amount, line.computed)
  return differsFromComputed ? `${line.explanation} Scritto a mano: il calcolo dice ${formatAbsoluteAmount(line.computed!)}.` : line.explanation
}

/** Cifre dell'anno, acconti e saldo: uguali per tasse effettive e previste, cambia solo la base degli incassi. */
function Figures({ tax, deadlines, installments, forecast = false }: { tax: YearTax; deadlines: readonly ChainDeadline[]; installments: readonly ChainInstallment[]; forecast?: boolean }) {
  const { summary } = tax
  // L'eccedenza si mostra solo se per quel tributo è stato versato almeno un acconto dell'anno.
  const excessOf = (type: 'substitute_tax' | 'inps', excess: number) =>
    deadlines.some((d) => d.transaction_id !== null && d.reference_year === tax.year && d.tax_type === `${type}_advance`) ? excess : 0
  // Quanto entra nel calcolo come pagato nell'anno; di questo, ciò che non ha un movimento è ancora una previsione.
  const inYear: Record<TaxKey, number> = { substituteTax: summary.substituteTaxInYear, inps: summary.inpsPaid }
  const paid = (type: 'substitute_tax' | 'inps') => paidInYear(deadlines, installments, tax.year, type)
  const toPay = (key: TaxKey, type: 'substitute_tax' | 'inps') => Math.max(0, Math.round(inYear[key] * 100) - Math.round(paid(type) * 100)) / 100
  const due: Record<TaxKey, number> = { substituteTax: summary.substituteTax, inps: summary.inpsDue }
  const excess: Record<TaxKey, number> = { substituteTax: summary.substituteTaxExcess, inps: summary.inpsExcess }
  const wide = useMediaQuery(minWidthQuery('tablet'))
  const incomeLabel = forecast ? 'Incassi stimati a fine anno' : 'Incassi professionali a oggi'
  const advanceName = (position: string) => (position === 'first' ? 'Primo acconto' : 'Secondo acconto')
  const advanceDetail = (a: (typeof summary.advances)[number]) => `${formatDate(a.dueDate)} · ${a.method === 'historic' ? 'Storico' : 'Previsionale'}`
  if (!wide) {
    return (
      <>
        <dl className="tax-page__card">
          <Row label={incomeLabel} amount={summary.collections} />
          <Row label="Base imponibile" amount={summary.taxableBase} />
          <Row label="INPS dedotta dal reddito (saldo anno prima + acconti)" amount={summary.inpsPaid} />
        </dl>
        {[...TAXES].reverse().map((t) => (
          <section key={t.key} className="tax-page__card">
            <h3>{t.label}</h3>
            <dl className="tax-page__rows">
              <Row label="Dovuto dell'anno" amount={due[t.key]} />
              {summary.advances.map((a, i) => (
                <Row key={a.position} label={advanceName(a.position)} detail={advanceDetail(a)} amount={a[t.key].amount} note={lineNote(a[t.key], tax.manualAdvances[t.key][i] ?? false)} />
              ))}
              <Row label="Saldo dell'anno" amount={tax.balance[t.key].saved ?? tax.balance[t.key].computed} note={manualBalanceNote(tax.balance[t.key])} />
              {excessOf(t.type, excess[t.key]) > 0 && (
                <Row label={<>Versato in eccesso, stima <ProvisionalBadge year={tax.year} /></>} amount={excess[t.key]} />
              )}
              {!forecast && <Row label="Pagato nell'anno (saldo + acconti)" amount={paid(t.type)} />}
              {!forecast && <Row label="Previsione: ancora da pagare" amount={toPay(t.key, t.type)} forecast />}
            </dl>
          </section>
        ))}
        <p className="tax-page__why">Saldo = importo dovuto meno gli acconti. Non calcolabile se un acconto non lo è.</p>
      </>
    )
  }
  return (
    <div className="tax-page__card">
      <table className="tax-table">
        <thead>
          <tr>
            <td />
            {TAXES.map((t) => <th key={t.key} scope="col">{t.label}</th>)}
          </tr>
        </thead>
        <tbody>
          <Shared label={incomeLabel} amount={summary.collections} />
          <Shared label="Base imponibile" amount={summary.taxableBase} />
          <Shared label="INPS dedotta dal reddito (saldo anno prima + acconti)" amount={summary.inpsPaid} taxes={['substituteTax']} />
        </tbody>
        <tbody>
          <tr>
            <th scope="row">Dovuto dell'anno</th>
            {TAXES.map((t) => <td key={t.key}><Value amount={due[t.key]} /></td>)}
          </tr>
        </tbody>
        {summary.advances.map((a, i) => (
          <tbody key={a.position}>
            <tr>
              <th scope="row">
                {advanceName(a.position)}
                <span className="tax-page__why">{advanceDetail(a)}</span>
              </th>
              {TAXES.map((t) => <td key={t.key}><Value amount={a[t.key].amount} /></td>)}
            </tr>
            <Notes notes={TAXES.map((t) => ({ short: t.short, text: lineNote(a[t.key], tax.manualAdvances[t.key][i] ?? false) }))} />
          </tbody>
        ))}
        <tbody>
          <tr>
            <th scope="row">Saldo dell'anno</th>
            {TAXES.map((t) => <td key={t.key}><Value amount={tax.balance[t.key].saved ?? tax.balance[t.key].computed} /></td>)}
          </tr>
          <Notes notes={TAXES.map((t) => ({ short: t.short, text: balanceNote(tax.balance[t.key], excessOf(t.type, excess[t.key]), tax.year) }))} />
        </tbody>
        {!forecast && (
          <tbody>
            <tr>
              <th scope="row">Pagato nell'anno (saldo + acconti)</th>
              {TAXES.map((t) => <td key={t.key}><Value amount={paid(t.type)} /></td>)}
            </tr>
            <tr className="tax-table__forecast">
              <th scope="row">Previsione: ancora da pagare</th>
              {TAXES.map((t) => <td key={t.key}><Value amount={toPay(t.key, t.type)} /></td>)}
            </tr>
          </tbody>
        )}
      </table>
      <p className="tax-page__why">Saldo = importo dovuto meno gli acconti. Non calcolabile se un acconto non lo è.</p>
    </div>
  )
}

export default function TaxPage() {
  const [year, setYear] = useState(() => new Date().getFullYear())
  const state = useTaxSummary(year)
  const { summary, status, tax, planned } = state

  return (
    <main className="tax-page">
      <h1>Tasse e contributi</h1>
      <TaxNav />
      <YearSelector year={year} onChange={setYear} />
      {status !== 'ready' ? (
        <LoadState status={status} error="Non riesco a leggere i dati fiscali. Riprova più tardi." className="tax-page__note" />
      ) : !summary ? (
        <section className="tax-page__empty">
          <h2>Mancano i parametri fiscali del {year}</h2>
          <p>
            Servono per calcolare imposta sostitutiva, INPS, acconti e saldo: aliquote, coefficiente di redditività e contributi dell'anno.
          </p>
          <Link to={`${paths.taxParameters}?year=${year}`} className="tax-page__cta">
            Inserisci i parametri del {year}
          </Link>
        </section>
      ) : (
        <>
          <section className="tax-page__part" aria-label="Tasse effettive">
            <h2>Tasse effettive</h2>
            <p className="tax-page__note">Solo su quanto hai già incassato: sono quelle degli F24. Acconti e saldo si scrivono a mano con «Modifica importo» nel Calendario F24.</p>
            <Figures tax={tax!} deadlines={state.deadlines} installments={state.installments} />
          </section>
          <TaxCreditSection state={state} />
          <section className="tax-page__part" aria-label="Tasse previste">
            <h2>Tasse previste</h2>
            <p className="tax-page__note">Incassato più incassi previsti: sono quelle del Budget. Si aggiornano da sole, qui si leggono soltanto.</p>
            <Figures tax={planned!} deadlines={state.deadlines} installments={state.installments} forecast />
          </section>
        </>
      )}
    </main>
  )
}
