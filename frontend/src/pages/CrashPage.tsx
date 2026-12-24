/** Errore imprevisto durante il disegno di una pagina: al posto della schermata tecnica in inglese. */
export default function CrashPage() {
  return (
    <main role="alert">
      <h1>Qualcosa è andato storto</h1>
      <p>La pagina non si è potuta mostrare. I dati salvati non sono stati toccati.</p>
      <a href="/">Ricarica dalla Home</a>
    </main>
  )
}
