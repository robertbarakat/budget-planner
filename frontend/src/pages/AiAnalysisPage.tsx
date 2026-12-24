import { useMemo, useState } from 'react'
import { useInsights } from '../api/insights.queries.ts'
import AnalysisNav from '../components/AnalysisNav.tsx'
import ChoiceChips from '../components/ChoiceChips.tsx'
import { NATURES, NATURE_LABELS, parseAnalysis, type AnalysisIdea, type AnalysisItem } from '../lib/analysis-payload.ts'
import { formatAbsoluteAmount } from '../lib/format-amount.ts'
import './AiAnalysisPage.css'
import { loadStatus } from '../lib/query-status.ts'
import LoadState from '../components/LoadState.tsx'

const dateFormat = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })
const monthFormat = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const monthName = new Intl.DateTimeFormat('it-IT', { month: 'long', timeZone: 'UTC' })

const monthLabel = (iso: string) => {
  const text = monthFormat.format(new Date(`${iso}T00:00:00Z`))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function ItemRow({ item }: { item: AnalysisItem }) {
  const [open, setOpen] = useState(false)
  return (
    <li>
      <button type="button" className="ai-analysis__row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="ai-analysis__chevron" aria-hidden="true" />
        <span className="ai-analysis__row-text">
          <span className="ai-analysis__row-title">{item.title}</span>
          <span className="ai-analysis__row-meta">
            <span className={`ai-analysis__badge ai-analysis__badge--${item.nature}`}>{NATURE_LABELS[item.nature]}</span>
            {item.annualSaving !== null && <span> · risparmio stimato {formatAbsoluteAmount(item.annualSaving)} all'anno</span>}
          </span>
        </span>
        <span className="num ai-analysis__row-amount">{formatAbsoluteAmount(item.amountYtd)}</span>
      </button>
      {open && <p className="ai-analysis__detail">{item.detail}</p>}
    </li>
  )
}

function IdeaList({ title, note, ideas }: { title: string; note: string; ideas: AnalysisIdea[] }) {
  if (ideas.length === 0) return null
  return (
    <section className="ai-analysis__card" aria-label={title}>
      <h2>{title}</h2>
      <p className="ai-analysis__note">{note}</p>
      <ul className="ai-analysis__list">
        {ideas.map((idea) => (
          <li key={idea.title} className="ai-analysis__idea">
            <span className="ai-analysis__row-title">{idea.title}</span>
            <span className="ai-analysis__text">{idea.detail}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Analisi IA: sempre l'ultima analisi (reale dei mesi chiusi). Lo storico resta nel database. */
export default function AiAnalysisPage() {
  const insights = useInsights()
  const status = loadStatus(insights)
  const rows = insights.data ?? []
  const [filter, setFilter] = useState('all')
  const row = rows[0]
  const analysis = useMemo(() => (row ? parseAnalysis(row.payload) : null), [row])
  const present = analysis ? NATURES.filter((n) => analysis.items.some((i) => i.nature === n)) : []
  const shown = analysis?.items.filter((i) => filter === 'all' || i.nature === filter) ?? []
  const upTo = row ? monthLabel(row.month).toLowerCase() : ''

  return (
    <main className="ai-analysis">
      <h1>Analisi</h1>
      <AnalysisNav />
      {status !== 'ready' ? (
        <LoadState status={status} error="Non riesco a leggere le analisi. Riprova più tardi." className="ai-analysis__note" />
      ) : !row ? (
        <section className="ai-analysis__card" aria-label="Analisi IA">
          <p className="ai-analysis__note">Nessuna analisi ancora. La prima arriva il 2 del mese, dopo la chiusura dell'ultimo mese.</p>
        </section>
      ) : (
        <>
          {!analysis ? (
            <p role="alert" className="ai-analysis__note">
              L'analisi di questo mese non è leggibile. Alla prossima esecuzione verrà rifatta.
            </p>
          ) : (
            <>
              <section className="ai-analysis__card" aria-labelledby="ai-summary">
                <h2 id="ai-summary">Il quadro di {upTo}</h2>
                <p className="ai-analysis__text">{analysis.summary}</p>
                <p className="ai-analysis__note">
                  Dati da gennaio a {monthName.format(new Date(`${row.month}T00:00:00Z`))} (mesi chiusi). I mesi aperti sono solo previsione e non entrano nei confronti.
                </p>
              </section>
              <section className="ai-analysis__card" aria-labelledby="ai-items">
                <h2 id="ai-items">Le voci che contano</h2>
                {analysis.items.length === 0 ? (
                  <p className="ai-analysis__note">Nessuna voce da segnalare.</p>
                ) : (
                  <>
                    {present.length > 1 && (
                      <ChoiceChips
                        label="Mostra"
                        options={[{ value: 'all', label: 'Tutte' }, ...present.map((n) => ({ value: n, label: NATURE_LABELS[n] }))]}
                        value={filter}
                        onChange={setFilter}
                      />
                    )}
                    <p className="ai-analysis__note">Importi reali da gennaio. Tocca una voce per il consiglio.</p>
                    <ul className="ai-analysis__list">
                      {shown.map((item) => (
                        <ItemRow key={`${item.budgetItemId}/${item.title}`} item={item} />
                      ))}
                    </ul>
                  </>
                )}
              </section>
              <IdeaList title="Spunti sulle entrate" note="Idee generali, non fatti sui tuoi dati." ideas={analysis.incomeIdeas} />
              <IdeaList title="Da confermare col commercialista" note="Segnalazioni sul fisco, non consigli." ideas={analysis.taxFlags} />
              <p className="ai-analysis__note ai-analysis__foot">Aggiornata il {dateFormat.format(new Date(row.updated_at))}. Analisi dell'IA sulla tua spesa reale.</p>
            </>
          )}
        </>
      )}
    </main>
  )
}
