import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { queryClient } from './query-client.ts'
import { authService, type AuthApi } from './auth.service.ts'

/** `expired`: la sessione è scaduta mentre si salvava; la pagina resta com'è e si chiede di accedere di nuovo. */
export type SessionStatus = 'loading' | 'signedIn' | 'signedOut' | 'expired'

interface SessionValue {
  status: SessionStatus
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

/** Tiene la sessione di Supabase: la ripristina al caricamento e la segue nei cambi. */
export function SessionProvider({ service = authService, children }: { service?: AuthApi; children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('loading')

  // Si era dentro, e l'uscita non è stata chiesta con «Esci».
  const signedIn = useRef(false)
  const leaving = useRef(false)
  const waiting = useRef(false)

  useEffect(() => {
    let active = true
    const apply = (session: unknown) => {
      if (!active) return
      if (session) {
        signedIn.current = true
        leaving.current = false
        // Rientrati dopo una scadenza: si rileggono i dati.
        if (waiting.current) void queryClient.invalidateQueries()
        waiting.current = false
        setStatus('signedIn')
        return
      }
      // Scaduta mentre si salva: non si cambia pagina e non si perde quello che è scritto nel modulo.
      if (signedIn.current && !leaving.current && queryClient.isMutating() > 0) {
        waiting.current = true
        setStatus('expired')
        return
      }
      // Già in attesa di un nuovo accesso (`waiting`): altri avvisi di "nessuna sessione" non cambiano nulla.
      if (waiting.current && !leaving.current) return
      signedIn.current = false
      setStatus('signedOut')
      // Dopo l'uscita nessun dato dell'utente resta in cache.
      queryClient.clear()
    }
    const unsubscribe = service.onChange(apply)
    service.getSession().then(apply, () => apply(null))
    return () => {
      active = false
      unsubscribe()
    }
  }, [service])

  const signIn = useCallback((email: string, password: string) => service.signIn(email, password), [service])
  const signOut = useCallback(() => {
    leaving.current = true
    return service.signOut()
  }, [service])
  const value = useMemo(() => ({ status, signIn, signOut }), [status, signIn, signOut])

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession va usato dentro SessionProvider')
  return value
}
