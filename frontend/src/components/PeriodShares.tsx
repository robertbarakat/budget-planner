import { useBudgetItems, useMacroAreas } from '../api/classification.queries.ts'
import { formatAbsoluteAmount } from '../lib/format-amount.ts'
import Amount from './Amount.tsx'
import { buildShares, type ShareRow } from '../lib/shares.ts'
import './SummaryCard.css'
import './PeriodShares.css'

const percentFormat = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

function Row({ row, level }: { row: ShareRow; level: 'area' | 'item' }) {
  return (
    <span className={`shares__row shares__row--${level}`}>
      <span className="shares__name">{row.name}</span>
      <span className="shares__value num">
        {formatAbsoluteAmount(row.cents / 100)} · <strong>{percentFormat.format(row.percent)}%</strong>
      </span>
      <span className="shares__bar" aria-hidden="true">
        <span style={{ width: `${Math.min(100, row.percent)}%` }} />
      </span>
    </span>
  )
}

/** Ripartizione: quanto pesa ogni gruppo e ogni voce sulle uscite e sulle entrate del periodo. */
export default function PeriodShares({ rows }: { rows: readonly { type: 'expense' | 'income'; budgetItemId: number | null; amountCents: number }[] }) {
  const areas = useMacroAreas()
  const items = useBudgetItems()
  if (!areas.data || !items.data) return null
  const input = rows
  const itemInput = items.data.map((i) => ({ id: i.id, name: i.name, macroAreaId: i.macro_area_id }))
  const areaInput = areas.data.map((a) => ({ id: a.id, name: a.name }))
  const kinds = [
    { kind: 'expense' as const, title: 'Ripartizione uscite' },
    { kind: 'income' as const, title: 'Ripartizione entrate' },
  ]
  return (
    <div className="shares">
      {kinds.map(({ kind, title }) => {
        const result = buildShares(kind, input, itemInput, areaInput)
        if (result.totalCents === 0) return null
        return (
          <details key={kind} className="shares__card">
            <summary className="summary-card shares__summary">
              {title}
              <Amount value={(kind === 'expense' ? -result.totalCents : result.totalCents) / 100} />
              <span className="shares__chevron" aria-hidden="true" />
            </summary>
            <ul className="shares__list">
              {result.areas.map((area) => (
                <li key={area.id ?? 'none'}>
                  <details className="shares__area">
                    <summary>
                      <Row row={area} level="area" />
                    </summary>
                    <ul className="shares__items">
                      {area.items.map((item) => (
                        <li key={item.id ?? 'none'}>
                          <Row row={item} level="item" />
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ul>
          </details>
        )
      })}
    </div>
  )
}
