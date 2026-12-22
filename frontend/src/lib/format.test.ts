import type { FastingPlan, PlanOptions } from '@/api/types'
import {
  differsOnlyInSulfonylureaDose,
  formatEventTime,
  planProblems,
} from '@/components/simulator/plan'
import fixtures from '@/test/fixtures.json'
import {
  addDays,
  addMinutes,
  daysBetween,
  doctorNameWithTitle,
  formatDate,
  formatRelativeDay,
  formatTime,
  joinDateTime,
  splitDateTime,
  stripDoctorTitle,
} from './format'

test('dates are written in full and times use the 12-hour clock', () => {
  expect(formatDate('2026-10-28', 'en')).toBe('28 October 2026')
  expect(formatDate('2026-10-28', 'hi')).toBe('28 अक्टूबर 2026')
  expect(formatTime('2026-10-28T19:31', 'en')).toBe('7:31 pm')
  expect(formatTime('2026-10-28T04:30:00', 'en')).toBe('4:30 am')
})

test('plan times keep their local date and time', () => {
  expect(splitDateTime('2026-10-28T08:00:00')).toEqual({ date: '2026-10-28', time: '08:00' })
  expect(joinDateTime('2026-10-28', '20:30')).toBe('2026-10-28T20:30:00')
  expect(addDays('2026-10-31', 1)).toBe('2026-11-01')
  expect(addMinutes('2026-10-28T23:30:00', 90)).toBe('2026-10-29T01:00:00')
  expect(daysBetween('2026-10-28', '2026-10-27')).toBe(-1)
})

test('the plan form finds the problems that stop a simulation', () => {
  const plan = fixtures.plan as FastingPlan
  const options = fixtures.options as PlanOptions
  expect(planProblems(plan, options)).toEqual([])
  const backwards = { ...plan, fast_end: plan.fast_start }
  expect(planProblems(backwards, options)).toContain('fastEnd')
  const tooHigh = {
    ...plan,
    medicines: plan.medicines.map((m, i) => (i === 0 ? { ...m, dose: 40 } : m)),
  }
  expect(planProblems(tooHigh, options)).toEqual(['dose:0'])
  const zeroDose = {
    ...plan,
    medicines: plan.medicines.map((m, i) => (i === 0 ? { ...m, dose: 0 } : m)),
  }
  expect(planProblems(zeroDose, options)).toEqual(['dose:0'])
  const negativeCarbs = {
    ...plan,
    meals: plan.meals.map((m, i) => (i === 0 ? { ...m, carbs_g: -5 } : m)),
  }
  expect(planProblems(negativeCarbs, options)).toEqual(['carbs'])
  const sameActivityTime = {
    ...plan,
    activities: plan.activities.map((a, i) => (i === 0 ? { ...a, end: a.start } : a)),
  }
  expect(planProblems(sameActivityTime, options)).toEqual(['activityEnd'])
})

test('detects when two plans differ only in a sulfonylurea dose', () => {
  const planA = fixtures.plan as FastingPlan
  const options = fixtures.options as PlanOptions
  const onlySuChanged = {
    ...planA,
    plan_name: 'Plan B',
    medicines: planA.medicines.map((m) => (m.name === 'glimepiride' ? { ...m, dose: 1 } : m)),
  }
  expect(differsOnlyInSulfonylureaDose(planA, onlySuChanged, options)).toBe(true)

  const timingAlsoChanged = {
    ...onlySuChanged,
    medicines: onlySuChanged.medicines.map((m) =>
      m.name === 'dapagliflozin' ? { ...m, time: '2026-10-28T20:30:00' } : m,
    ),
  }
  expect(differsOnlyInSulfonylureaDose(planA, timingAlsoChanged, options)).toBe(false)
})

test('adds a doctor title only when the name does not start with one', () => {
  expect(doctorNameWithTitle('Meera Iyer', 'en')).toBe('Dr Meera Iyer')
  expect(doctorNameWithTitle('Prof. Verma', 'en')).toBe('Prof. Verma')
  expect(doctorNameWithTitle('Dr. Ananya Rao', 'en')).toBe('Dr. Ananya Rao')
  expect(doctorNameWithTitle('मीरा अय्यर', 'hi')).toBe('डॉ. मीरा अय्यर')
  expect(doctorNameWithTitle('डॉ. मीरा अय्यर', 'hi')).toBe('डॉ. मीरा अय्यर')
  expect(stripDoctorTitle('Dr A')).toBe('A')
  expect(stripDoctorTitle('Prof. Verma')).toBe('Verma')
})

test('writes a plan event time as a list label or inside a sentence', async () => {
  const { default: i18n } = await import('@/i18n')
  const t = i18n.getFixedT('en')
  const time = '2026-10-15T08:00:00'
  expect(formatEventTime(time, '2026-10-15', true, 'en', t)).toBe('Day of the fast, 8:00 am')
  expect(formatEventTime(time, '2026-10-15', true, 'en', t, 'sentence')).toBe(
    '8:00 am on the day of the fast',
  )
  expect(formatEventTime('2026-10-14T20:00:00', '2026-10-15', true, 'en', t, 'sentence')).toBe(
    '8:00 pm on the day before the fast',
  )
  expect(formatEventTime(time, '2026-10-15', false, 'en', t, 'sentence')).toBe('8:00 am')
})

test('a fast date is also described relative to today', () => {
  const today = new Date(2026, 9, 26, 22, 30)
  expect(formatRelativeDay('2026-10-26', 'en', today)).toBe('today')
  expect(formatRelativeDay('2026-10-27', 'en', today)).toBe('tomorrow')
  expect(formatRelativeDay('2026-10-28', 'en', today)).toBe('in 2 days')
  expect(formatRelativeDay('2026-10-15', 'en', today)).toBe('11 days ago')
})

test('a Hindi relative date never uses the word that means both yesterday and tomorrow', () => {
  const today = new Date(2026, 9, 26)
  expect(formatRelativeDay('2026-10-26', 'hi', today)).toBe('आज')
  expect(formatRelativeDay('2026-10-27', 'hi', today)).toBe('1 दिन में')
  expect(formatRelativeDay('2026-10-25', 'hi', today)).toBe('1 दिन पहले')
  expect(formatRelativeDay('2026-10-28', 'hi', today)).toBe('2 दिन में')
})

test('a fast date that is far from today is described in months', () => {
  const today = new Date(2026, 9, 26)
  expect(formatRelativeDay('2027-02-20', 'en', today)).toBe('in 4 months')
  expect(formatRelativeDay('2026-08-20', 'en', today)).toBe('2 months ago')
})
