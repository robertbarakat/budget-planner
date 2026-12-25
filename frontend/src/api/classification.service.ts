import { ArchivableService, unwrap } from './base-service.ts'
import { getSupabase, type TypedSupabaseClient } from './supabase.ts'
import { toRuleError } from './api-error.ts'

/**
 * Area "classificazione": macro-aree, voci di budget e categorie
 * (categoria -> voce di budget -> macro-area).
 */
export class ClassificationService {
  readonly macroAreas: ArchivableService<'macro_areas'>
  readonly budgetItems: ArchivableService<'budget_items'>
  readonly categories: ArchivableService<'categories'>
  private readonly getClient: () => TypedSupabaseClient

  constructor(getClient: () => TypedSupabaseClient = getSupabase) {
    this.getClient = getClient
    this.macroAreas = new ArchivableService('macro_areas', getClient)
    this.budgetItems = new ArchivableService('budget_items', getClient)
    this.categories = new ArchivableService('categories', getClient)
  }

  /**
   * Sposta una categoria su un'altra voce con tutto ciò che è collegato: movimenti (anche passati), budget
   * della categoria e ricorrenze omonime. Fa tutto la funzione SQL `move_category`, in un'unica transazione.
   */
  async moveCategoryToBudgetItem(categoryId: number, budgetItemId: number): Promise<void> {
    const result = await this.getClient().rpc('move_category', { p_category_id: categoryId, p_budget_item_id: budgetItemId })
    if (result.error) throw toRuleError(result.error)
    unwrap(result)
  }
}

export const classificationService = new ClassificationService()
