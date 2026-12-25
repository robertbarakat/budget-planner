import { useRef } from 'react'
import { Outlet, useNavigation } from 'react-router'
import { queryClient } from './api/query-client.ts'
import { checkForUpdate } from './lib/register-sw.ts'
import { usePullToRefresh } from './lib/use-pull-to-refresh.ts'
import SideNav from './components/SideNav.tsx'
import MobileNav from './components/MobileNav.tsx'
import OfflineBanner from './components/OfflineBanner.tsx'
import TaxSyncBanner from './components/TaxSyncBanner.tsx'
import UpdateBanner from './components/UpdateBanner.tsx'
import './App.css'

// Layout radice: contenuto + navigazione.
export default function App() {
  const contentRef = useRef<HTMLDivElement>(null)
  // Vero finché si scarica la pagina scelta (su rete lenta resta visibile quella di prima).
  const loadingPage = useNavigation().state === 'loading'
  // Tirando giù dall'inizio della pagina si rileggono tutti i dati.
  const { pull, refreshing, threshold } = usePullToRefresh(contentRef, () => {
    // Oltre ai dati si cerca anche una nuova versione dell'app (con l'app installata non c'è il tasto ricarica).
    checkForUpdate()
    return queryClient.invalidateQueries()
  })
  return (
    <div className="app-shell">
      <div className="app-notices">
        <OfflineBanner />
        <TaxSyncBanner />
        <UpdateBanner />
      </div>
      <SideNav />
      <div className="app-content" ref={contentRef}>
        {(pull > 0 || refreshing) && (
          <div className="app-pull" role="status" style={{ height: refreshing ? threshold / 2 : pull / 2 }}>
            {refreshing ? 'Aggiorno…' : pull >= threshold ? 'Rilascia per aggiornare' : 'Tira per aggiornare'}
          </div>
        )}
        {loadingPage && (
          <p className="app-pull" role="status">
            Caricamento…
          </p>
        )}
        <Outlet />
      </div>
      <MobileNav />
    </div>
  )
}
