import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Collapsible, DropdownMenu } from 'radix-ui'
import StatusBadge from './StatusBadge.tsx'
import { ChevronIcon, MoreIcon } from './icons.tsx'
import { minWidthQuery } from '../styles/breakpoints.ts'
import { useMediaQuery } from '../lib/use-media-query.ts'
import './TreeNode.css'
import Form from './Form.tsx'
import Button from './Button.tsx'
import { useAction } from '../lib/use-action.ts'

export type TreeLevel = 1 | 2 | 3

export interface TreeNodeProps {
  level: TreeLevel
  name: string
  archived: boolean
  /** Testo accanto al nome, es. "3 voci". */
  count?: string
  onRename: (name: string) => Promise<unknown>
  onArchive: (archived: boolean) => Promise<unknown>
  /** Se presente si offre «Sposta» (non per gli archiviati). */
  onMove?: () => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Elementi figli (`<li>`); senza, il nodo è una foglia e non si apre. */
  children?: ReactNode
}

interface Action {
  label: string
  quiet?: boolean
  run: () => unknown
}

/**
 * Riga di un albero: nome (che apre e chiude i figli) e azioni. Da tablet in su le azioni sono in chiaro,
 * sul telefono stanno nel menu «⋯». La rinomina avviene nella stessa riga.
 */
export default function TreeNode({ level, name, archived, count, onRename, onArchive, onMove, open = false, onOpenChange, children }: TreeNodeProps) {
  const inline = useMediaQuery(minWidthQuery('tablet'))
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const startingRename = useRef(false)
  const expandable = children !== undefined
  const Heading = level === 1 ? 'h2' : 'h3'

  async function save(event: FormEvent) {
    event.preventDefault()
    const next = draft.trim()
    if (next && next !== name) {
      // Se il salvataggio fallisce (l'errore arriva dalla snackbar) il testo resta nel campo.
      const ok = await onRename(next).then(() => true, () => false)
      if (!ok) return
    }
    setEditing(false)
  }

  // Un'azione per volta sulla riga: niente doppio «Archivia».
  const [runAction, acting] = useAction((action: Action) => action.run())

  const actions: Action[] = [
    {
      label: 'Rinomina',
      run: () => {
        setDraft(name)
        startingRename.current = true
        setEditing(true)
      },
    },
    ...(onMove && !archived ? [{ label: 'Sposta', run: onMove }] : []),
    { label: archived ? 'Ripristina' : 'Archivia', quiet: true, run: () => onArchive(!archived) },
  ]

  const label = (
    <>
      <span className="tree__name">{name}</span>
      {archived && <StatusBadge>{level === 1 ? 'Archiviato' : 'Archiviata'}</StatusBadge>}
      {count && <span className="tree__count">{count}</span>}
    </>
  )

  return (
    <Collapsible.Root asChild open={open} onOpenChange={onOpenChange}>
      <li className={`tree__node tree__node--${level}`}>
        {editing ? (
          <Form
            className="tree__row tree__edit"
            onSubmit={save}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
          >
            <input aria-label={`Nome di ${name}`} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
            <Button type="submit" variant="link">
              Salva
            </Button>
            <button type="button" className="text-link text-link--quiet" onClick={() => setEditing(false)}>
              Annulla
            </button>
          </Form>
        ) : (
          <div className="tree__row">
            {expandable ? (
              // Titolo attorno al pulsante: con lo screen reader si salta da un gruppo (o voce) all'altro.
              <Heading className="tree__heading">
                <Collapsible.Trigger className="tree__label tree__toggle">
                  <span className="tree__chevron">
                    <ChevronIcon direction="right" />
                  </span>
                  {label}
                </Collapsible.Trigger>
              </Heading>
            ) : (
              <div className="tree__label">
                <span className="tree__chevron" />
                {label}
              </div>
            )}
            {inline ? (
              <span className="tree__actions">
                {actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    className={action.quiet ? 'text-link text-link--quiet' : 'text-link'}
                    aria-label={`${action.label} ${name}`}
                    disabled={acting}
                    onClick={() => runAction(action)}
                  >
                    {action.label}
                  </button>
                ))}
              </span>
            ) : (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger className="tree__more" aria-label={`Azioni per ${name}`}>
                  <MoreIcon />
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    className="tree__menu"
                    align="end"
                    // Con «Rinomina» il focus deve restare sul campo appena comparso, non tornare al pulsante.
                    onCloseAutoFocus={(e) => {
                      if (startingRename.current) e.preventDefault()
                      startingRename.current = false
                    }}
                  >
                    {actions.map((action) => (
                      <DropdownMenu.Item key={action.label} className="tree__menu-item" disabled={acting} onSelect={() => runAction(action)}>
                        {action.label}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}
          </div>
        )}
        {expandable && (
          <Collapsible.Content>
            <ul className="tree__children">{children}</ul>
          </Collapsible.Content>
        )}
      </li>
    </Collapsible.Root>
  )
}
