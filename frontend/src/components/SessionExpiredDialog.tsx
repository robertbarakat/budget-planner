import { LoginForm } from '../pages/LoginPage.tsx'
import FormDialog from './FormDialog.tsx'

/** Sopra la pagina com'era: si rientra e si ripreme «Salva». Non si chiude senza rientrare. */
export default function SessionExpiredDialog() {
  return (
    <FormDialog
      open
      title="Sessione scaduta"
      description="Non è stato salvato nulla. Accedi di nuovo e riprova: quello che hai scritto è ancora lì."
    >
      <LoginForm heading={false} />
    </FormDialog>
  )
}
