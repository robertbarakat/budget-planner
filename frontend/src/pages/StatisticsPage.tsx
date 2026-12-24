import { memo, useMemo, useState } from 'react'
import {
  breakdownByArea,
  filterStatTransactions,
  monthlyTotals,
  totalsOf,
  type BreakdownArea,
  type StatContext,
  type StatFilters,
  type StatTransaction,
} from 'budget-planner-shared'
import { useAccounts } from '../api/accounts.queries.ts'
import { useBudgetItems, useCategories, useMacroAreas } from '../api/classification.queries.ts'
import { useYearTransactions } from '../api/transactions.queries.ts'
import AnalysisNav from '../components/AnalysisNav.tsx'
import Amount from '../components/Amount.tsx'
import BarChart from '../components/BarChart.tsx'
import YearSelector from '../components/YearSelector.tsx'
import { formatAbsoluteAmount } from '../lib/format-amount.ts'
import { todayIso } from '../lib/dates.ts'
import { monthName, monthOptions } from '../lib/months.ts'
import './StatisticsPage.css'
import { loadStatus } from '../lib/query-status.ts'
import LoadState from '../components/LoadState.tsx'

const percent = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 })

function toStat(rows: readonly { type: 'expense' | 'income' | 'transfer'; transaction_date: string; amount: number; account_id: number; category_id: number | null; budget_item_id: number | null }[]): StatTransaction[] {
  return rows.map((t) => ({ type: t.type, date: t.transaction_date, amount: Number(t.amount), accountId: t.account_id, categoryId: t.category_id, budgetItemId: t.budget_item_id }))
}

function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: React.ReactNode }) {
  return (
    <label className="stats__filter">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </label>
  )
}

const BreakdownCard = memo(function BreakdownCard({ title, areas, areaNames, itemNames }: { title: string; areas: BreakdownArea[]; areaNames: ReadonlyMap<number, string>; itemNames: ReadonlyMap<number, string> }) {
  const [open, setOpen] = useState<number | null | 'none'>('none')
  const total = areas.reduce((sum, a) => sum + a.totalCents, 0)
  return (
    <section className="stats__card" aria-label={title}>
      <h2>{title}</h2>
      <p className="stats__note">Tocca una macro area per vedere le sue voci.</p>
      {areas.length === 0 ? (
        <p className="stats__note">Nessun movimento nel periodo.</p>
      ) : (
        <ul className="stats__list">
          {areas.map((a) => {
            const share = total === 0 ? 0 : (a.totalCents / total) * 100
            const expanded = open === a.areaId
            return (
              <li key={a.areaId ?? 'none'}>
                <button type="button" className="stats__row" aria-expanded={expanded} onClick={() => setOpen(expanded ? 'none' : a.areaId)}>
                  <span className="stats__row-head">
                    <span className="stats__row-name">
                      <span className="stats__chevron" aria-hidden="true" />
                      {a.areaId === null ? 'Senza macro area' : (areaNames.get(a.areaId) ?? 'Macro area')}
                    </span>
                    <span className="num">
                      {formatAbsoluteAmount(a.totalCents / 100)} · <strong>{percent.format(share)}%</strong>
                    </span>
                  </span>
                  <span className="stats__bar" aria-hidden="true">
                    <span style={{ width: `${Math.min(100, share)}%` }} />
                  </span>
                </button>
                {expanded && (
                  <ul className="stats__sub">
                    {a.items.map((i) => (
                      <li key={i.itemId ?? 'none'}>
                        <span>{i.itemId === null ? 'Senza voce' : (itemNames.get(i.itemId) ?? 'Voce')}</span>
                        <span className="num">{formatAbsoluteAmount(i.totalCents / 100)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
})

export default function StatisticsPage() {
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [month, setMonth] = useState('')
  const [areaId, setAreaId] = useState('')
  const [itemId, setItemId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [accountId, setAccountId] = useState('')
  const [type, setType] = useState<StatFilters['type']>('both')

  const current = useYearTransactions(year)
  const previous = useYearTransactions(year - 1)
  const areas = useMacroAreas()
  const items = useBudgetItems()
  const categories = useCategories()
  const accounts = useAccounts()
  const status = loadStatus(current, previous, areas, items, categories, accounts)

  const ctx = useMemo<StatContext>(
    () => ({
      itemOfCategory: new Map((categories.data ?? []).map((c) => [c.id, c.budget_item_id])),
      areaOfItem: new Map((items.data ?? []).map((i) => [i.id, i.macro_area_id])),
      kindOfItem: new Map((items.data ?? []).map((i) => [i.id, i.kind])),
    }),
    [categories.data, items.data],
  )
  const filters: StatFilters = {
    month: month === '' ? null : Number(month),
    areaId: areaId === '' ? null : Number(areaId),
    itemId: itemId === '' ? null : Number(itemId),
    categoryId: categoryId === '' ? null : Number(categoryId),
    accountId: accountId === '' ? null : Number(accountId),
    type,
  }

  // Anno in corso, tutto l'anno: i numeri arrivano a oggi, e l'anno prima si confronta fino allo stesso giorno.
  const today = todayIso()
  const toToday = year === Number(today.slice(0, 4)) && month === ''
  const cutoff = toToday ? today.slice(4) : null
  const periodText = month !== '' ? monthName(Number(month)) : toToday ? `fino al ${today.slice(8, 10)}/${today.slice(5, 7)}/${today.slice(0, 4)}` : `anno ${year}`

  const view = useMemo(() => {
    if (!current.data || !previous.data) return null
    const bothSides = { ...filters, type: 'both' as const }
    const shown = filterStatTransactions(toStat(current.data), ctx, bothSides)
    return {
      totals: totalsOf(shown),
      previousTotals: totalsOf(filterStatTransactions(toStat(previous.data).filter((t) => cutoff === null || t.date <= `${year - 1}${cutoff}`), ctx, bothSides)),
      months: monthlyTotals(shown),
      expenseAreas: breakdownByArea(shown, ctx, 'expense'),
      incomeAreas: breakdownByArea(shown, ctx, 'income'),
    }
    // I filtri sono ricavati dallo stato qui sotto: la vista si ricalcola solo quando cambiano loro o i dati.
  }, [current.data, previous.data, ctx, month, areaId, itemId, categoryId, accountId, cutoff, year])

  // Proprietà dei grafici stabili: il grafico si ridisegna solo quando cambiano i dati, non a ogni render della pagina.
  const monthChart = useMemo(() => {
    if (!view) return null
    return {
      labels: view.months.map((m) => monthName(m.month).slice(0, 3)),
      series: [
        ...(type !== 'expense' ? [{ label: 'Entrate', colorToken: '--color-positive', data: view.months.map((m) => m.incomeCents / 100) }] : []),
        ...(type !== 'income' ? [{ label: 'Uscite', colorToken: '--color-negative', data: view.months.map((m) => m.expenseCents / 100) }] : []),
      ],
    }
  }, [view, type])
  const areaNames = useMemo(() => new Map((areas.data ?? []).map((a) => [a.id, a.name])), [areas.data])
  const itemNames = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i.name])), [items.data])

  const itemOptions = (items.data ?? []).filter((i) => areaId === '' || i.macro_area_id === Number(areaId))
  const categoryOptions = (categories.data ?? []).filter((c) => (itemId === '' ? areaId === '' || itemOptions.some((i) => i.id === c.budget_item_id) : c.budget_item_id === Number(itemId)))
  const delta = (now: number, before: number) => (before === 0 ? '—' : `${now >= before ? '+' : '−'}${percent.format((Math.abs(now - before) / before) * 100)}% sul ${year - 1}${cutoff ? ' (stesso periodo)' : ''}`)

  return (
    <main className="stats">
      <h1>Analisi</h1>
      <AnalysisNav />
      <YearSelector year={year} onChange={setYear} />
      <section className="stats__filters" aria-label="Filtri">
        <Select label="Periodo" value={month} onChange={setMonth}>
          <option value="">Tutto l'anno</option>
          {monthOptions().map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </Select>
        <Select label="Macro area" value={areaId} onChange={(v) => { setAreaId(v); setItemId(''); setCategoryId('') }}>
          <option value="">Tutte le macro aree</option>
          {(areas.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </Select>
        <Select label="Voce" value={itemId} onChange={(v) => { setItemId(v); setCategoryId('') }}>
          <option value="">Tutte le voci</option>
          {itemOptions.map((i) => (
            <option key={i.id} value={i.id}>{i.name}</option>
          ))}
        </Select>
        <Select label="Categoria" value={categoryId} onChange={setCategoryId}>
          <option value="">Tutte le categorie</option>
          {categoryOptions.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
        <Select label="Conto" value={accountId} onChange={setAccountId}>
          <option value="">Tutti i conti</option>
          {(accounts.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </Select>
        <Select label="Tipo" value={type} onChange={(v) => setType(v as StatFilters['type'])}>
          <option value="both">Entrate e uscite</option>
          <option value="expense">Solo uscite</option>
          <option value="income">Solo entrate</option>
        </Select>
      </section>

      {status !== 'ready' || !view ? (
        <LoadState status={status} error="Non riesco a leggere i dati. Riprova più tardi." className="stats__note" />
      ) : (
        <>
          <dl className="stats__kpis">
            <div className="stats__kpi">
              <dt>Entrate ({periodText})</dt>
              <dd><Amount value={view.totals.incomeCents / 100} /></dd>
              <span>{delta(view.totals.incomeCents, view.previousTotals.incomeCents)}</span>
            </div>
            <div className="stats__kpi">
              <dt>Uscite ({periodText})</dt>
              <dd><Amount value={-view.totals.expenseCents / 100} /></dd>
              <span>{delta(view.totals.expenseCents, view.previousTotals.expenseCents)}</span>
            </div>
            <div className="stats__kpi">
              <dt>Differenza ({periodText})</dt>
              <dd><Amount value={(view.totals.incomeCents - view.totals.expenseCents) / 100} /></dd>
              <span>{view.totals.incomeCents > 0 ? `${percent.format(((view.totals.incomeCents - view.totals.expenseCents) / view.totals.incomeCents) * 100)}% delle entrate` : '—'}</span>
            </div>
          </dl>

          <section className="stats__card" aria-labelledby="stats-months">
            <h2 id="stats-months">Entrate e uscite mese per mese</h2>
            {monthChart && <BarChart height={260} ariaLabel="Entrate e uscite per mese" labels={monthChart.labels} series={monthChart.series} />}
          </section>

          <div className="stats__pair">
            {type !== 'income' && <BreakdownCard title="Uscite per macro area" areas={view.expenseAreas} areaNames={areaNames} itemNames={itemNames} />}
            {type !== 'expense' && <BreakdownCard title="Entrate per macro area" areas={view.incomeAreas} areaNames={areaNames} itemNames={itemNames} />}
          </div>
        </>
      )}
    </main>
  )
}
