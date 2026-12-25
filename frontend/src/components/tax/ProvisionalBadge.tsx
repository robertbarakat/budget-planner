import { todayIso } from '../../lib/dates.ts'
import StatusBadge from '../StatusBadge.tsx'

/** «provvisorio» accanto a una cifra dell'anno `year`, fino al 31/12 compreso; dal 1° gennaio dopo non c'è più. */
export default function ProvisionalBadge({ year }: { year: number }) {
  if (todayIso() > `${year}-12-31`) return null
  return <StatusBadge>provvisorio</StatusBadge>
}
