import { useState, type FormEvent } from 'react'
import {
  useBudgetItems,
  useCategories,
  useCreateBudgetItem,
  useCreateCategory,
  useCreateMacroArea,
  useMacroAreas,
  useMoveCategoryToBudgetItem,
  useSetArchivedBudgetItem,
  useSetArchivedCategory,
  useSetArchivedMacroArea,
  useUpdateBudgetItem,
  useUpdateCategory,
  useUpdateMacroArea,
} from '../../api/classification.queries.ts'
import { useActiveRecurrences } from '../../api/recurrences.queries.ts'
import { useOpenForecasts } from '../../api/revenue.queries.ts'
import './settings.css'
import './StructurePage.css'
import TreeNode from '../../components/TreeNode.tsx'
import MoveDialog from '../../components/MoveDialog.tsx'
import { useSnackbar } from '../../components/Snackbar.tsx'
import { todayIso } from '../../lib/dates.ts'
import Form from '../../components/Form.tsx'
import Button from '../../components/Button.tsx'
import { loadStatus } from '../../lib/query-status.ts'
import LoadState from '../../components/LoadState.tsx'

type Kind = 'income' | 'expense'

/** Pulsante «+ …» che si apre in un campo nome. */
function AddName({ label, level, onAdd }: { label: string; level?: 2 | 3; onAdd: (name: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const Wrapper = level ? 'li' : 'div'
  const className = level ? `tree__add tree__add--${level}` : undefined
  if (!open) {
    return (
      <Wrapper className={className}>
        <button type="button" className="text-link structure__add" onClick={() => setOpen(true)}>
          + {label}
        </button>
      </Wrapper>
    )
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    const next = name.trim()
    if (!next) return
    const ok = await onAdd(next).then(() => true, () => false)
    if (ok) {
      setName('')
      setOpen(false)
    }
  }
  return (
    <Wrapper className={className}>
      <Form className="structure__edit" onSubmit={submit}>
        <input aria-label={label} placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <Button type="submit" variant="link">
          Aggiungi
        </Button>
        <button type="button" className="text-link text-link--quiet" onClick={() => setOpen(false)}>
          Annulla
        </button>
      </Form>
    </Wrapper>
  )
}

const KINDS: { kind: Kind; label: string; hint: string }[] = [
  { kind: 'expense', label: 'Uscite', hint: 'I soldi che spendi, divisi per gruppo (es. Casa → Affitto).' },
  { kind: 'income', label: 'Entrate', hint: 'I soldi che incassi, divisi per gruppo.' },
]

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'it')

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// Albero a tre livelli: gruppo (macro-area) → voce → categoria, separato tra Uscite ed Entrate.
export default function StructurePage() {
  const macroAreas = useMacroAreas({ orderBy: [{ column: 'sort_order' }, { column: 'id' }] })
  const budgetItems = useBudgetItems({ orderBy: [{ column: 'sort_order' }, { column: 'id' }] })
  const categories = useCategories({ orderBy: [{ column: 'sort_order' }, { column: 'id' }] })
  const createArea = useCreateMacroArea()
  const updateArea = useUpdateMacroArea()
  const archiveArea = useSetArchivedMacroArea()
  const createItem = useCreateBudgetItem()
  const updateItem = useUpdateBudgetItem()
  const archiveItem = useSetArchivedBudgetItem()
  const createCategory = useCreateCategory()
  const updateCategory = useUpdateCategory()
  const archiveCategory = useSetArchivedCategory()
  const [kind, setKind] = useState<Kind>('expense')
  const [showArchived, setShowArchived] = useState(false)

  const status = loadStatus(macroAreas, budgetItems, categories)
  const items = budgetItems.data ?? []
  const cats = categories.data ?? []
  const nextOrder = (rows: { sort_order: number }[]) => rows.reduce((max, r) => Math.max(max, r.sort_order), -1) + 1
  const visible = <T extends { archived: boolean }>(rows: T[]) => (showArchived ? rows : rows.filter((r) => !r.archived))
  const areas = visible(macroAreas.data ?? [])
  const current = KINDS.find((k) => k.kind === kind)!
  const { showSuccess, showError } = useSnackbar()
  const recurrences = useActiveRecurrences()
  const openForecasts = useOpenForecasts()
  const moveCategory = useMoveCategoryToBudgetItem()
  const [movingCategoryId, setMovingCategoryId] = useState<number | null>(null)
  const [movingItemId, setMovingItemId] = useState<number | null>(null)
  const [openNodes, setOpenNodes] = useState<ReadonlySet<string>>(new Set())
  const toggle = (key: string) => (open: boolean) =>
    setOpenNodes((nodes) => {
      const next = new Set(nodes)
      if (open) next.add(key)
      else next.delete(key)
      return next
    })

  // Lo impedisce già il database; qui si dice quali ricorrenze cambiare.
  async function archiveIfUnused(subject: string, uses: (r: { budget_item_id: number; category_id: number }) => boolean, archive: () => Promise<unknown>, archived: boolean) {
    const today = todayIso()
    const used = archived ? (recurrences.data ?? []).filter((r) => uses(r) && (r.end_date === null || r.end_date >= today)) : []
    if (used.length > 0) {
      const names = used.map((r) => `«${r.name}»`).join(', ')
      const fix = used.length === 1 ? 'cambia la sua categoria o archiviala' : 'cambia la loro categoria o archiviale'
      showError(`${subject} ${used.length === 1 ? 'dalla ricorrenza' : 'dalle ricorrenze'} ${names}: prima ${fix}.`)
      return
    }
    await archive()
  }

  // Anche questo lo impedisce il database: un cliente con incassi previsti aperti non si archivia.
  async function archiveIfCollected(itemIds: number[], archive: () => Promise<unknown>, archived: boolean) {
    const open = archived ? (openForecasts.data ?? []).filter((f) => itemIds.includes(f.budget_item_id)) : []
    if (open.length > 0) {
      const names = [...new Set(open.map((f) => `«${items.find((i) => i.id === f.budget_item_id)?.name}»`))].join(', ')
      showError(`Ci sono incassi previsti ancora aperti per ${names}: prima incassali o eliminali nella scheda del cliente.`)
      return
    }
    await archive()
  }

  function moveItemDialog() {
    const item = items.find((i) => i.id === movingItemId)
    const from = macroAreas.data?.find((a) => a.id === item?.macro_area_id)
    if (!item || !from) return null
    // Nei ricavi professionali stanno i clienti: una voce di uscita non ci può entrare.
    // E una voce va solo in gruppi che hanno già voci del suo tipo, o ancora vuoti.
    const fits = (areaId: number) => {
      const inside = items.filter((i) => i.macro_area_id === areaId && !i.archived)
      return inside.length === 0 || inside.some((i) => i.kind === item.kind)
    }
    const targets = (macroAreas.data ?? [])
      .filter((a) => !a.archived && a.id !== from.id && (item.kind === 'income' || !a.is_professional) && fits(a.id))
      .sort(byName)
    return (
      <MoveDialog
        title={`Sposta «${item.name}»`}
        description={`Voce del gruppo «${from.name}». La seguono categorie, movimenti, budget e ricorrenze, anche degli anni passati.`}
        fieldLabel="Nuovo gruppo"
        groups={[{ options: targets }]}
        blocked={targets.length === 0 ? 'Non ci sono altri gruppi: creane prima uno.' : undefined}
        notice={(id) => professionalNotice(from.id, id)}
        onClose={() => setMovingItemId(null)}
        onConfirm={async (id) => {
          const sortOrder = nextOrder(items.filter((i) => i.macro_area_id === id))
          await updateItem.mutateAsync({ id: item.id, values: { macro_area_id: id, sort_order: sortOrder } })
          toggle(`area-${id}`)(true)
          showSuccess(`«${item.name}» ora è nel gruppo «${targets.find((a) => a.id === id)?.name}».`)
        }}
      />
    )
  }

  function moveCategoryDialog() {
    const category = cats.find((c) => c.id === movingCategoryId)
    const from = items.find((i) => i.id === category?.budget_item_id)
    if (!category || !from) return null
    const areaList = macroAreas.data ?? []
    const groups = areaList
      .filter((a) => !a.archived)
      .sort(byName)
      .map((a) => ({
        label: a.name,
        options: items.filter((i) => i.macro_area_id === a.id && i.kind === from.kind && i.id !== from.id && !i.archived).sort(byName),
      }))
      .filter((g) => g.options.length > 0)
    const emptied = !cats.some((c) => c.budget_item_id === from.id && c.id !== category.id && !c.archived)
    const blocked =
      emptied && from.tax_role
        ? 'È l\'unica categoria di una voce fiscale, che serve per pagare gli F24: prima aggiungine un\'altra.'
        : groups.length === 0
          ? 'Non ci sono altre voci dello stesso tipo: creane prima una.'
          : undefined
    return (
      <MoveDialog
        title={`Sposta «${category.name}»`}
        description={`Categoria della voce «${from.name}». La seguono le sue ricorrenze, i movimenti e il budget, anche degli anni passati. Il budget scritto sulla voce senza categoria resta dov'è.`}
        fieldLabel="Nuova voce"
        groups={groups}
        blocked={blocked}
        notice={(id) => {
          const to = items.find((i) => i.id === id)
          if (!to) return null
          return (
            <>
              {professionalNotice(from.macro_area_id, to.macro_area_id)}
              {(from.tax_role || to.tax_role) && (
                <p className="move-dialog__notice">Attenzione: cambia i movimenti di una voce fiscale.</p>
              )}
              {emptied && <p className="move-dialog__notice">«{from.name}» resta senza categorie: puoi archiviarla.</p>}
            </>
          )
        }}
        onClose={() => setMovingCategoryId(null)}
        onConfirm={async (id) => {
          const to = items.find((i) => i.id === id)!
          await moveCategory.mutateAsync({ categoryId: category.id, budgetItemId: id })
          toggle(`area-${to.macro_area_id}`)(true)
          toggle(`item-${id}`)(true)
          showSuccess(`«${category.name}» ora è nella voce «${to.name}».`)
        }}
      />
    )
  }

  /** Avviso quando lo spostamento entra o esce dalla macro-area dei ricavi professionali (contano per le tasse). */
  function professionalNotice(fromAreaId: number, toAreaId: number) {
    const professional = (id: number) => Boolean(macroAreas.data?.find((a) => a.id === id)?.is_professional)
    if (professional(fromAreaId) === professional(toAreaId)) return null
    return (
      <p className="move-dialog__notice">
        Attenzione: {professional(toAreaId) ? 'entra nei' : 'esce dai'} ricavi professionali. Il calcolo delle tasse cambia, anche per gli anni passati.
      </p>
    )
  }

  return (
    <main className="settings structure">
      <h1>Voci e categorie</h1>
      <div className="structure__tabs" role="group" aria-label="Tipo">
        {KINDS.map((k) => (
          <button key={k.kind} type="button" aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)}>
            {k.label}
          </button>
        ))}
      </div>
      <p className="settings__status">{current.hint} Tocca un nome per aprirlo.</p>
      {status !== 'ready' ? (
        <LoadState status={status} error="Non riesco a leggere i dati. Riprova più tardi." className="settings__status" />
      ) : (
        <>
          <AddName label="Nuovo gruppo" onAdd={(name) => createArea.mutateAsync({ name, sort_order: nextOrder(macroAreas.data ?? []) })} />
          <ul className="structure__tree" aria-label={current.label}>
            {areas.map((area) => {
              const areaItems = items.filter((i) => i.macro_area_id === area.id)
              const shown = visible(areaItems.filter((i) => i.kind === kind))
              // Gruppi senza voci di questo tipo: si mostrano solo se non hanno voci di nessun tipo (appena creati).
              if (shown.length === 0 && areaItems.length > 0) return null
              return (
                <TreeNode
                  key={area.id}
                  level={1}
                  name={area.name}
                  archived={area.archived}
                  count={counted(shown.filter((i) => !i.archived).length, 'voce', 'voci')}
                  open={openNodes.has(`area-${area.id}`)}
                  onOpenChange={toggle(`area-${area.id}`)}
                  onRename={(name) => updateArea.mutateAsync({ id: area.id, values: { name } })}
                  onArchive={(archived) =>
                    archiveIfUnused(
                      'Gruppo usato',
                      (r) => areaItems.some((i) => i.id === r.budget_item_id),
                      () => archiveIfCollected(areaItems.map((i) => i.id), () => archiveArea.mutateAsync({ id: area.id, archived }), archived),
                      archived,
                    )
                  }
                >
                  {shown.map((item) => {
                    const itemCats = cats.filter((c) => c.budget_item_id === item.id)
                    return (
                      <TreeNode
                        key={item.id}
                        level={2}
                        name={item.name}
                        archived={item.archived}
                        count={counted(itemCats.filter((c) => !c.archived).length, 'categoria', 'categorie')}
                        open={openNodes.has(`item-${item.id}`)}
                        onOpenChange={toggle(`item-${item.id}`)}
                        onRename={(name) => updateItem.mutateAsync({ id: item.id, values: { name } })}
                        onArchive={(archived) =>
                          archiveIfUnused(
                            'Voce usata',
                            (r) => r.budget_item_id === item.id,
                            () => archiveIfCollected([item.id], () => archiveItem.mutateAsync({ id: item.id, archived }), archived),
                            archived,
                          )
                        }
                        onMove={() => setMovingItemId(item.id)}
                      >
                        {visible(itemCats).map((cat) => (
                          <TreeNode
                            key={cat.id}
                            level={3}
                            name={cat.name}
                            archived={cat.archived}
                            onRename={(name) => updateCategory.mutateAsync({ id: cat.id, values: { name } })}
                            onArchive={(archived) =>
                              archiveIfUnused('Categoria usata', (r) => r.category_id === cat.id, () => archiveCategory.mutateAsync({ id: cat.id, archived }), archived)
                            }
                            onMove={() => setMovingCategoryId(cat.id)}
                          />
                        ))}
                        {!item.archived && (
                          <AddName
                            label="Nuova categoria"
                            level={3}
                            onAdd={(name) => createCategory.mutateAsync({ name, budget_item_id: item.id, sort_order: nextOrder(itemCats) })}
                          />
                        )}
                      </TreeNode>
                    )
                  })}
                  {!area.archived && (
                    <AddName
                      label={kind === 'income' ? 'Nuova voce di entrata' : 'Nuova voce di uscita'}
                      level={2}
                      onAdd={(name) => createItem.mutateAsync({ name, kind, macro_area_id: area.id, sort_order: nextOrder(areaItems) })}
                    />
                  )}
                </TreeNode>
              )
            })}
          </ul>
          {moveItemDialog()}
          {moveCategoryDialog()}
          <label className="structure__toggle">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Mostra anche gli archiviati
          </label>
        </>
      )}
    </main>
  )
}
