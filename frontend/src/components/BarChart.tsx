import { useEffect, useRef } from 'react'
import { BarController, BarElement, CategoryScale, Chart, LinearScale, Tooltip } from 'chart.js'
import './BarChart.css'

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip)

export interface BarSeries {
  label: string
  data: number[]
  /** Nome del token CSS del colore (per esempio `--color-primary`). */
  colorToken: string
}

const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })
const compact = new Intl.NumberFormat('it-IT', { notation: 'compact', maximumFractionDigits: 1 })

/** Grafico a barre (Chart.js) con i colori presi dai token. */
export default function BarChart({
  labels,
  series,
  height,
  ariaLabel,
}: {
  labels: string[]
  series: BarSeries[]
  height: number
  ariaLabel: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let chart: Chart | undefined
    try {
      const css = getComputedStyle(document.documentElement)
      const token = (name: string) => css.getPropertyValue(name).trim()
      const ticks = { color: token('--color-text-muted'), font: { size: 11 } }
      const valueAxis = { grid: { color: token('--color-border') }, ticks: { ...ticks, callback: (v: string | number) => compact.format(Number(v)) } }
      const categoryAxis = { grid: { display: false }, ticks: { ...ticks, autoSkip: false } }
      chart = new Chart(canvas, {
        type: 'bar',
        data: {
          labels,
          datasets: series.map((s) => ({ label: s.label, data: s.data, backgroundColor: token(s.colorToken), borderRadius: 3, maxBarThickness: 14 })),
        },
        options: {
          interaction: { mode: 'index', intersect: false },
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${euro.format(Number(c.parsed.y))}` } },
          },
          scales: { x: categoryAxis, y: valueAxis },
        },
      })
    } catch {
      // Senza canvas (per esempio nei test) il grafico non si disegna: la pagina resta leggibile dai numeri.
    }
    return () => chart?.destroy()
  }, [labels, series])

  return (
    <div className="bar-chart" style={{ height }}>
      <canvas ref={canvasRef} role="img" aria-label={ariaLabel} />
      <ul className="bar-chart__legend" aria-hidden="true">
        {series.map((s) => (
          <li key={s.label}>
            <span className="bar-chart__swatch" style={{ background: `var(${s.colorToken})` }} />
            {s.label}
          </li>
        ))}
      </ul>
    </div>
  )
}
