import type { PatientRow } from '@/api/types'
import fixtures from '@/test/fixtures.json'
import { filterPatients, nextStep, sortPatients } from './patientList'

const rows = fixtures.patients as PatientRow[]
const ids = (list: PatientRow[]) => list.map((row) => row.patient_id)
const fastName = (row: PatientRow) => row.fast

test('the search matches a name in either script, a patient number or a fast', () => {
  expect(ids(filterPatients(rows, { text: 'sunita', fastName }))).toEqual(['SY-0001'])
  expect(ids(filterPatients(rows, { text: 'सुनीता', fastName }))).toEqual(['SY-0001'])
  expect(ids(filterPatients(rows, { text: ' sy-0002 ', fastName }))).toEqual(['SY-0002'])
  expect(ids(filterPatients(rows, { text: 'karva', fastName }))).toEqual(['SY-0001'])
  expect(filterPatients(rows, { text: 'nobody', fastName })).toEqual([])
})

test('every word of the search must match, in any order', () => {
  expect(ids(filterPatients(rows, { text: 'sharma karva', fastName }))).toEqual(['SY-0001'])
  expect(filterPatients(rows, { text: 'sharma ramadan', fastName })).toEqual([])
})

test('the list can show only the patients with one plan status', () => {
  const withApproved = rows.map((row, i) => ({
    ...row,
    plan_status: i === 0 ? ('approved' as const) : ('draft' as const),
  }))
  expect(ids(filterPatients(withApproved, { text: '', status: 'approved', fastName }))).toEqual([
    rows[0].patient_id,
  ])
  expect(filterPatients(withApproved, { text: '', status: 'all', fastName })).toHaveLength(rows.length)
})

test('the patients can be sorted by chance, fast date, IDF-DAR score or name', () => {
  const byChance = sortPatients(rows, 'chance', 'en').map((row) => row.chance_of_low_during_fast.value)
  expect(byChance).toEqual([...byChance].sort((a, b) => b - a))
  const byDate = sortPatients(rows, 'date', 'en').map((row) => row.fast_date)
  expect(byDate).toEqual([...byDate].sort())
  const byScore = sortPatients(rows, 'idfDar', 'en').map((row) => row.idf_dar_total)
  expect(byScore).toEqual([...byScore].sort((a, b) => b - a))
  expect(sortPatients(rows, 'name', 'en')[0].name).toBe([...rows.map((row) => row.name)].sort()[0])
})

test('sorting does not change the list that the service sent', () => {
  const before = ids(rows)
  sortPatients(rows, 'name', 'en')
  expect(ids(rows)).toEqual(before)
})

test('the next step follows the plan status', () => {
  expect(nextStep('not_started')).toEqual({ key: 'test', path: '/simulator' })
  expect(nextStep('draft')).toEqual({ key: 'continue', path: '/simulator' })
  expect(nextStep('approved')).toEqual({ key: 'print', path: '/plan' })
})
