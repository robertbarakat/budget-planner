// Registra il service worker (solo in produzione), cerca nuove versioni e le attiva.
type Listener = (waiting: ServiceWorker | null) => void
type UpdatingListener = (updating: boolean) => void

/** Entro questo tempo dall'apertura una nuova versione si attiva da sola: non c'è ancora nulla di digitato da perdere. */
const LAUNCH_WINDOW_MS = 15_000
/** Se la nuova versione non prende il controllo entro questo tempo, l'avviso "aggiornamento in corso" sparisce. */
const UPDATE_TIMEOUT_MS = 10_000
/** La schermata di caricamento resta almeno questo tempo, così si fa in tempo a leggerla invece di lampeggiare. */
const MIN_UPDATING_MS = 800
const CHECK_INTERVAL_MS = 60 * 60 * 1000

let waitingWorker: ServiceWorker | null = null
let registration: ServiceWorkerRegistration | null = null
let updating = false
let updatingSince: number | null = null
let hideTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<Listener>()
const updatingListeners = new Set<UpdatingListener>()

function setWaiting(worker: ServiceWorker | null): void {
  waitingWorker = worker
  listeners.forEach((l) => l(worker))
}

function setUpdating(value: boolean): void {
  updating = value
  updatingSince = value ? (updatingSince ?? Date.now()) : null
  updatingListeners.forEach((l) => l(value))
}

/** Si iscrive agli aggiornamenti in attesa (per il banner); restituisce la funzione per annullare. */
export function onUpdateAvailable(listener: Listener): () => void {
  listeners.add(listener)
  listener(waitingWorker)
  return () => {
    listeners.delete(listener)
  }
}

/** Si iscrive allo stato "aggiornamento in corso" (per la schermata con il caricamento). */
export function onUpdating(listener: UpdatingListener): () => void {
  updatingListeners.add(listener)
  listener(updating)
  return () => {
    updatingListeners.delete(listener)
  }
}

/** Mostra la schermata di caricamento; sparisce da sola se la nuova versione non parte. */
function showUpdating(): void {
  setUpdating(true)
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => setUpdating(false), UPDATE_TIMEOUT_MS)
}

/** Fa prendere il controllo al worker nuovo: la pagina si ricarica da sola (controllerchange). */
function activate(worker: ServiceWorker): void {
  showUpdating()
  const shown = Date.now() - (updatingSince ?? Date.now())
  setTimeout(() => worker.postMessage({ type: 'SKIP_WAITING' }), Math.max(0, MIN_UPDATING_MS - shown))
}

/** Attiva la versione in attesa (pulsante "Aggiorna"). */
export function applyUpdate(): void {
  if (waitingWorker) activate(waitingWorker)
}

/** Cerca subito una nuova versione (apertura, ritorno in primo piano, "tira per aggiornare"). */
export function checkForUpdate(): void {
  void registration?.update().catch(() => {})
}

/**
 * Registra il worker e sorveglia le nuove versioni. Una versione trovata nei primi secondi dall'apertura
 * si attiva da sola; più tardi resta in attesa e compare il banner "Aggiorna".
 * Esportata per i test, che passano contenitore, documento e orologio.
 */
export async function watchUpdates(
  container: ServiceWorkerContainer,
  doc: Pick<Document, 'addEventListener' | 'visibilityState'>,
  now: () => number = () => performance.now(),
): Promise<void> {
  const reg = await container.register('/sw.js', { updateViaCache: 'none' })
  registration = reg

  const handle = (worker: ServiceWorker | null) => {
    // Un worker nuovo con un controller attivo = aggiornamento (non la prima installazione).
    if (!worker || !container.controller) return
    if (now() < LAUNCH_WINDOW_MS) activate(worker)
    else setWaiting(worker)
  }
  const track = (worker: ServiceWorker | null) => {
    if (!worker) return
    if (worker.state === 'installed') {
      handle(worker)
      return
    }
    // Nei primi secondi la schermata di caricamento c'è già mentre la nuova versione si scarica.
    if (container.controller && now() < LAUNCH_WINDOW_MS) showUpdating()
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') handle(worker)
      else if (worker.state === 'redundant') setUpdating(false)
    })
  }

  handle(reg.waiting)
  track(reg.installing)
  reg.addEventListener('updatefound', () => track(reg.installing))
  checkForUpdate()
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') checkForUpdate()
  })
  setInterval(checkForUpdate, CHECK_INTERVAL_MS)
}

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const container = navigator.serviceWorker
  let reloading = false
  container.addEventListener('controllerchange', () => {
    if (reloading) return
    reloading = true
    window.location.reload()
  })
  window.addEventListener('load', () => {
    void watchUpdates(container, document).catch(() => {})
  })
}
