import { useRef, useState } from 'react'
import { AppError } from '../api/api-error.ts'

/**
 * Il blocco del doppio invio dell'app: finché l'azione (asincrona) è in corso, le chiamate successive si ignorano.
 * Lo usano `Button` e `Form`: nelle schermate basta che `onClick`/`onSubmit` restituiscano la promessa.
 * Gli errori dell'app (`AppError`) li mostra già la snackbar: qui si assorbono.
 */
export function useAction<A extends unknown[]>(action: ((...args: A) => unknown) | undefined): [(...args: A) => void, boolean] {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)

  function run(...args: A) {
    if (running.current) return
    const result = action?.(...args)
    if (!(result instanceof Promise)) return
    running.current = true
    setBusy(true)
    void result
      .catch((error: unknown) => {
        if (!(error instanceof AppError)) throw error
      })
      .finally(() => {
        running.current = false
        setBusy(false)
      })
  }

  return [run, busy]
}
