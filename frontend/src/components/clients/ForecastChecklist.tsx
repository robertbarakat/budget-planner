import type { RevenueForecast } from 'budget-planner-shared'
import { collectionMonthOf, forecastAmount, monthLabel, sortByCollection, workMonthOf } from '../../lib/collections.ts'
import { formatAmount } from '../../lib/format-amount.ts'

/** Scelta tra le previsioni aperte: più di una (caselle) oppure una sola (`single`, pallini). */
export default function ForecastChecklist({
  forecasts,
  selected,
  onChange,
  single,
  legend,
}: {
  forecasts: readonly RevenueForecast[]
  selected: ReadonlySet<number>
  onChange: (next: Set<number>) => void
  single?: boolean
  legend: string
}) {
  return (
    <fieldset className="client-checks">
      <legend className="client-checks__legend">{legend}</legend>
      {sortByCollection(forecasts).map((f) => (
        <label key={f.id} className="client-checks__row">
          <input
            type={single ? 'radio' : 'checkbox'}
            name={single ? 'forecast' : undefined}
            checked={selected.has(f.id)}
            onChange={(e) => {
              const next = new Set(single ? [] : selected)
              if (e.target.checked) next.add(f.id)
              else next.delete(f.id)
              onChange(next)
            }}
          />
          <span>
            Lavoro di {monthLabel(workMonthOf(f))}
            <span className="client-checks__meta">atteso a {monthLabel(collectionMonthOf(f))}</span>
          </span>
          <span className="num">{formatAmount(forecastAmount(f))}</span>
        </label>
      ))}
    </fieldset>
  )
}
