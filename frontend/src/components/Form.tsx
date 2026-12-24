import { createContext, useContext, type FormEvent, type FormHTMLAttributes } from 'react'
import { useAction } from '../lib/use-action.ts'

const FormBusy = createContext(false)

/** `true` mentre il modulo che contiene il pulsante sta salvando. */
export const useFormBusy = () => useContext(FormBusy)

export interface FormProps extends Omit<FormHTMLAttributes<HTMLFormElement>, 'onSubmit'> {
  /** Restituisce la promessa del salvataggio: fino alla fine non si può inviare di nuovo (né col pulsante né con Invio). */
  onSubmit: (event: FormEvent<HTMLFormElement>) => unknown
}

/** Il modulo dell'app: niente ricaricamento della pagina, niente controlli nativi, niente doppio invio. */
export default function Form({ onSubmit, children, ...rest }: FormProps) {
  const [run, busy] = useAction(onSubmit)
  return (
    <form
      noValidate
      {...rest}
      onSubmit={(event) => {
        event.preventDefault()
        run(event)
      }}
    >
      <FormBusy value={busy}>{children}</FormBusy>
    </form>
  )
}
