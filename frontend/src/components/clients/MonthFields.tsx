import Field from '../Field.tsx'
import { monthOptions } from '../../lib/months.ts'
import type { YearMonth } from '../../lib/collections.ts'

const MONTHS = monthOptions()

/** Mese e anno affiancati. */
export default function MonthFields({
  label,
  value,
  onChange,
  error,
  help,
}: {
  label: string
  value: YearMonth
  onChange: (value: YearMonth) => void
  error?: string
  help?: string
}) {
  return (
    <div className="client-pair">
      <Field label={label} required error={error} help={help}>
        {(p) => (
          <select {...p} value={value.month} onChange={(e) => onChange({ ...value, month: Number(e.target.value) })}>
            {MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Anno" required>
        {(p) => (
          <input
            {...p}
            type="number"
            inputMode="numeric"
            aria-label={`Anno (${label.toLowerCase()})`}
            value={value.year}
            onChange={(e) => onChange({ ...value, year: Number(e.target.value) })}
          />
        )}
      </Field>
    </div>
  )
}
