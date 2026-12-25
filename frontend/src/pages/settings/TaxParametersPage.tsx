import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useSaveTaxParameters, useTaxParameters, useTaxParametersList } from '../../api/tax.queries.ts'
import Button from '../../components/Button.tsx'
import TaxNav from '../../components/TaxNav.tsx'
import Field from '../../components/Field.tsx'
import { useSnackbar } from '../../components/Snackbar.tsx'
import YearSelector from '../../components/YearSelector.tsx'
import {
  defaultAdvanceDates,
  draftFromTaxParameters,
  proposeTaxParameters,
  emptyTaxParametersDraft,
  type AdvanceMethod,
  validateTaxParameters,
  type TaxParametersDraft,
  type TaxParametersErrors,
} from '../../lib/tax-parameters-form.ts'
import './TaxParametersPage.css'
import './settings.css'
import Form from '../../components/Form.tsx'
import { loadStatus } from '../../lib/query-status.ts'
import LoadState from '../../components/LoadState.tsx'

export default function TaxParametersPage() {
  const [search] = useSearchParams()
  const [year, setYear] = useState(() => Number(search.get('year')) || new Date().getFullYear())
  const parameters = useTaxParameters(year)
  const saved = useTaxParametersList()
  const status = loadStatus(parameters, saved)
  const proposal = parameters.data ? null : proposeTaxParameters(year, saved.data ?? [])

  return (
    <main className="settings">
      <h1>Tasse e contributi</h1>
      <TaxNav />
      <h2>Parametri fiscali</h2>
      <p className="settings__status">Valori per anno: coefficiente, aliquote e dati dell'attività. I calcoli fiscali usano quelli dell'anno scelto.</p>
      <YearSelector year={year} onChange={setYear} />
      {status !== 'ready' ? (
        <LoadState status={status} error="Non riesco a leggere i parametri fiscali. Riprova più tardi." className="settings__status" />
      ) : (
        // La chiave rimonta il modulo quando cambia l'anno o i dati salvati, ripartendo dai valori letti.
        <TaxParametersForm
          key={`${year}-${parameters.data?.id ?? 'new'}`}
          year={year}
          initial={parameters.data ? draftFromTaxParameters(parameters.data) : (proposal?.draft ?? { ...emptyTaxParametersDraft, ...defaultAdvanceDates(year, saved.data ?? []) })}
          exists={parameters.data != null}
          proposedFrom={proposal?.fromYear ?? null}
        />
      )}
    </main>
  )
}

function TaxParametersForm({ year, initial, exists, proposedFrom }: { year: number; initial: TaxParametersDraft; exists: boolean; proposedFrom: number | null }) {
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<TaxParametersErrors>({})
  const save = useSaveTaxParameters()
  const { showSuccess } = useSnackbar()
  const set = <K extends keyof TaxParametersDraft>(key: K, value: TaxParametersDraft[K]) => setDraft((d) => ({ ...d, [key]: value }))

  async function submit() {
    const result = validateTaxParameters(draft, year)
    if ('errors' in result) {
      setErrors(result.errors)
      return
    }
    setErrors({})
    // Gli errori di salvataggio arrivano alla snackbar dal gestore globale.
    await save.mutateAsync({ year, values: result.values })
    showSuccess(`Parametri fiscali ${year} salvati.`)
  }

  return (
    <Form className="tax-parameters" onSubmit={submit}>
      {!exists && (
        <p className="settings__status">
          {proposedFrom === null
            ? `Nessun parametro per il ${year}: compila i campi e salva.`
            : `Valori proposti dal ${proposedFrom}, con le date del ${year}: controllali, cambia ciò che serve e salva. Finché non salvi non vale nulla.`}
        </p>
      )}
      <Field label="Coefficiente di redditività (%)" error={errors.profitabilityCoefficient} required>
        {(control) => (
          <input {...control} inputMode="decimal" value={draft.profitabilityCoefficient} onChange={(e) => set('profitabilityCoefficient', e.target.value)} />
        )}
      </Field>
      <Field label="Aliquota INPS (%)" error={errors.inpsRate} required>
        {(control) => <input {...control} inputMode="decimal" value={draft.inpsRate} onChange={(e) => set('inpsRate', e.target.value)} />}
      </Field>
      <Field label="Aliquota imposta sostitutiva (%)" error={errors.substituteTaxRate} required>
        {(control) => (
          <input {...control} inputMode="decimal" value={draft.substituteTaxRate} onChange={(e) => set('substituteTaxRate', e.target.value)} />
        )}
      </Field>
      <Field label="Anno di inizio attività" error={errors.activityStartYear} required>
        {(control) => <input {...control} inputMode="numeric" value={draft.activityStartYear} onChange={(e) => set('activityStartYear', e.target.value)} />}
      </Field>
      <Field label="Data primo acconto (vale anche per il saldo dell'anno prima)" error={errors.firstAdvanceDueDate} required>
        {(control) => <input {...control} type="date" value={draft.firstAdvanceDueDate} onChange={(e) => set('firstAdvanceDueDate', e.target.value)} />}
      </Field>
      <Field label="Metodo del primo acconto" help="Storico: come l'anno scorso. Previsionale: sugli incassi reali.">
        {(control) => (
          <select {...control} value={draft.firstAdvanceMethod} onChange={(e) => set('firstAdvanceMethod', e.target.value as AdvanceMethod)}>
            <option value="historic">Storico</option>
            <option value="forecast">Previsionale</option>
          </select>
        )}
      </Field>
      <Field label="Data secondo acconto" error={errors.secondAdvanceDueDate} required>
        {(control) => <input {...control} type="date" value={draft.secondAdvanceDueDate} onChange={(e) => set('secondAdvanceDueDate', e.target.value)} />}
      </Field>
      <Field label="Metodo del secondo acconto">
        {(control) => (
          <select {...control} value={draft.secondAdvanceMethod} onChange={(e) => set('secondAdvanceMethod', e.target.value as AdvanceMethod)}>
            <option value="historic">Storico</option>
            <option value="forecast">Previsionale</option>
          </select>
        )}
      </Field>
      <Field label="Primo acconto imposta (%)" error={errors.substituteTaxFirstAdvancePercent} help="Quota del dovuto: la decidi tu.">
        {(control) => <input {...control} inputMode="decimal" value={draft.substituteTaxFirstAdvancePercent} onChange={(e) => set('substituteTaxFirstAdvancePercent', e.target.value)} />}
      </Field>
      <Field label="Secondo acconto imposta (%)" error={errors.substituteTaxSecondAdvancePercent}>
        {(control) => <input {...control} inputMode="decimal" value={draft.substituteTaxSecondAdvancePercent} onChange={(e) => set('substituteTaxSecondAdvancePercent', e.target.value)} />}
      </Field>
      <Field label="Primo acconto INPS (%)" error={errors.inpsFirstAdvancePercent}>
        {(control) => <input {...control} inputMode="decimal" value={draft.inpsFirstAdvancePercent} onChange={(e) => set('inpsFirstAdvancePercent', e.target.value)} />}
      </Field>
      <Field label="Secondo acconto INPS (%)" error={errors.inpsSecondAdvancePercent}>
        {(control) => <input {...control} inputMode="decimal" value={draft.inpsSecondAdvancePercent} onChange={(e) => set('inpsSecondAdvancePercent', e.target.value)} />}
      </Field>
      <label className="tax-parameters__check">
        <input type="checkbox" checked={draft.isStartup} onChange={(e) => set('isStartup', e.target.checked)} />
        Start-up
      </label>
      <label className="tax-parameters__check">
        <input type="checkbox" checked={draft.hasOtherPensionCoverage} onChange={(e) => set('hasOtherPensionCoverage', e.target.checked)} />
        Altra copertura previdenziale
      </label>
      <Button type="submit" loading={save.isPending}>
        {proposedFrom === null ? 'Salva' : `Conferma e salva il ${year}`}
      </Button>
    </Form>
  )
}
