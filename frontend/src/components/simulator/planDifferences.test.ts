import type { FastingPlan } from '@/api/types'
import { planDifferences } from '@/components/simulator/planDifferences'
import fixtures from '@/test/fixtures.json'

const planA = fixtures.plan as unknown as FastingPlan

test('reports no difference between two plans with the same content', () => {
  const planB = { ...planA, plan_name: 'Plan B: changed plan', status: 'approved' as const }
  expect(planDifferences(planA, planB)).toEqual({ window: false, water: false, items: [] })
})

test('pairs a moved medicine with the same medicine in Plan A', () => {
  const planB = fixtures.plan_b as unknown as FastingPlan
  // Plan B moves the morning metformin to sargi and dapagliflozin to the evening. The evening
  // metformin is the same in both plans, so it must not be paired with the morning dose.
  expect(planDifferences(planA, planB).items.filter((item) => item.kind === 'medicine')).toEqual([
    { kind: 'medicine', indexA: 1, indexB: 1 },
    { kind: 'medicine', indexA: 2, indexB: 2 },
  ])
})

test('pairs the remaining dose with its equal when one of two doses is removed', () => {
  const planB = { ...planA, medicines: planA.medicines.filter((_, index) => index !== 1) }
  expect(planDifferences(planA, planB).items).toEqual([{ kind: 'medicine', indexA: 1, indexB: null }])
})

test('reports added and changed meals, activities and the fasting window', () => {
  const planB: FastingPlan = {
    ...planA,
    fast_end: '2026-10-28T19:00:00',
    water_allowed: !planA.water_allowed,
    meals: [{ ...planA.meals[0], carbs_g: 45 }, planA.meals[1], { ...planA.meals[0], label: 'Milk' }],
    activities: [],
  }
  expect(planDifferences(planA, planB)).toEqual({
    window: true,
    water: true,
    items: [
      { kind: 'meal', indexA: 0, indexB: 0 },
      { kind: 'meal', indexA: null, indexB: 2 },
      { kind: 'activity', indexA: 0, indexB: null },
    ],
  })
})
