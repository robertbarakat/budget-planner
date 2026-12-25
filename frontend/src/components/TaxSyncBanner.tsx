import { useTaxSync } from '../lib/use-tax-sync.ts'
import { useOnline } from '../lib/use-online.ts'
import Banner from './Banner.tsx'
import Button from './Button.tsx'

/** Aggiorna da sola tasse e F24; si vede solo se l'aggiornamento non riesce. */
export default function TaxSyncBanner() {
  const { failed, retry } = useTaxSync()
  const online = useOnline()
  if (!failed || !online) return null
  return (
    <Banner tone="warning">
      <span aria-hidden="true">!</span> Tasse e F24 non aggiornati: restano le cifre di prima.{' '}
      <Button variant="link" onClick={retry}>
        Riprova
      </Button>
    </Banner>
  )
}
