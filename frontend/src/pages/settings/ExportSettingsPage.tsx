import { useMemo, useState } from 'react'
import { useExportYear, useFirstDataYear } from '../../api/export.queries.ts'
import Button from '../../components/Button.tsx'
import Field from '../../components/Field.tsx'
import './ExportSettingsPage.css'
import './settings.css'
import Form from '../../components/Form.tsx'

const PAST_YEARS = 3

export default function ExportSettingsPage() {
  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState(currentYear)
  const firstYear = useFirstDataYear()
  const exportYear = useExportYear()

  // Dal primo anno con dati (o 3 anni indietro) fino all'anno prossimo.
  const years = useMemo(() => {
    const from = Math.min(currentYear - PAST_YEARS, firstYear.data ?? currentYear - PAST_YEARS)
    return Array.from({ length: currentYear + 1 - from + 1 }, (_, index) => currentYear + 1 - index)
  }, [currentYear, firstYear.data])

  return (
    <main className="settings">
      <h1>Export</h1>
      <p className="settings__status">
        Scrive budget annuo, flusso di cassa e movimenti dell'anno scelto nel foglio «Budget Planner {year}» della cartella condivisa. Il foglio va creato prima a mano: l'app aggiorna solo quello.
      </p>
      <Form
        className="export-settings__form"
        // L'errore si mostra nella pagina (`exportYear.isError`).
        onSubmit={() => exportYear.mutateAsync(year).catch(() => undefined)}
      >
        <Field label="Anno">
          {(control) => (
            <select
              {...control}
              value={year}
              disabled={exportYear.isPending}
              onChange={(event) => {
                setYear(Number(event.target.value))
                exportYear.reset()
              }}
            >
              {years.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Button type="submit" loading={exportYear.isPending}>
          Esporta su Google Drive
        </Button>
      </Form>
      {exportYear.isSuccess && (
        <p role="status" className="export-settings__result">
          Foglio aggiornato:{' '}
          <a href={exportYear.data.url} target="_blank" rel="noopener noreferrer" className="settings__back">
            {exportYear.data.name} (si apre in una nuova scheda)
          </a>
        </p>
      )}
      {exportYear.isError && (
        <p role="alert" className="export-settings__error">
          <span aria-hidden="true">! </span>
          Export non riuscito: {exportYear.error.message}
        </p>
      )}
    </main>
  )
}
