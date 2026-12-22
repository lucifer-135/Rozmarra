import type { FastingPlan, PlannedActivity, PlannedMeal, PlannedMedicine } from '@/api/types'

export type PlanItemKind = 'meal' | 'medicine' | 'activity'

/** One meal, medicine or activity that is not the same in both plans. */
export interface ItemDifference {
  kind: PlanItemKind
  // The place of the item in each plan, or null when that plan does not have it.
  indexA: number | null
  indexB: number | null
}

export interface PlanDifferences {
  window: boolean
  water: boolean
  items: ItemDifference[]
}

const minute = (time: string) => time.slice(0, 16)

const mealContent = (meal: PlannedMeal) =>
  JSON.stringify([
    minute(meal.time),
    meal.label,
    meal.label_hi,
    meal.food_category,
    meal.carbs_g,
    meal.breaks_fast,
  ])
const medicineContent = (dose: PlannedMedicine) =>
  JSON.stringify([dose.name, dose.dose, minute(dose.time)])
const activityContent = (activity: PlannedActivity) =>
  JSON.stringify([activity.label, minute(activity.start), minute(activity.end), activity.mets])

function itemDifferences<Item>(
  kind: PlanItemKind,
  itemsA: readonly Item[],
  itemsB: readonly Item[],
  contentOf: (item: Item) => string,
  nameOf: (item: Item) => string,
): ItemDifference[] {
  const unmatchedB = new Set(itemsB.keys())
  const takeFromB = (matches: (item: Item) => boolean): number | null => {
    for (const index of unmatchedB) {
      if (matches(itemsB[index])) {
        unmatchedB.delete(index)
        return index
      }
    }
    return null
  }
  // Equal items are paired first. Otherwise a medicine that is taken twice could be paired with
  // its other dose, and the comparison would show a change that the doctor did not make.
  const changedA = [...itemsA.keys()].filter(
    (index) => takeFromB((item) => contentOf(item) === contentOf(itemsA[index])) === null,
  )
  const differences: ItemDifference[] = changedA.map((indexA) => ({
    kind,
    indexA,
    indexB: takeFromB((item) => nameOf(item) === nameOf(itemsA[indexA])),
  }))
  for (const indexB of unmatchedB) differences.push({ kind, indexA: null, indexB })
  return differences
}

/** What a doctor changed between two plans. The name and the approval of a plan do not count. */
export function planDifferences(planA: FastingPlan, planB: FastingPlan): PlanDifferences {
  return {
    window:
      minute(planA.fast_start) !== minute(planB.fast_start) ||
      minute(planA.fast_end) !== minute(planB.fast_end),
    water: planA.water_allowed !== planB.water_allowed,
    items: [
      ...itemDifferences('meal', planA.meals, planB.meals, mealContent, (meal) => meal.label),
      ...itemDifferences(
        'medicine',
        planA.medicines,
        planB.medicines,
        medicineContent,
        (dose) => dose.name,
      ),
      ...itemDifferences(
        'activity',
        planA.activities,
        planB.activities,
        activityContent,
        (activity) => activity.label,
      ),
    ],
  }
}
