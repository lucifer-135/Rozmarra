import type { PatientRow, PlanStatus } from '@/api/types'

// Searching, filtering and sorting the list of patients. The list is short enough to do this in the
// browser, so the doctor sees the result while typing.

export type StatusFilter = PlanStatus | 'all'
export type PatientSort = 'chance' | 'date' | 'idfDar' | 'name'

export const STATUS_FILTERS: StatusFilter[] = ['all', 'not_started', 'draft', 'approved']
export const PATIENT_SORTS: PatientSort[] = ['chance', 'date', 'idfDar', 'name']

/** The patients that match every word of the search text and the chosen plan status. */
export function filterPatients(
  rows: PatientRow[],
  {
    text,
    status = 'all',
    fastName,
  }: { text: string; status?: StatusFilter; fastName: (row: PatientRow) => string },
): PatientRow[] {
  const words = text.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((row) => {
    if (status !== 'all' && row.plan_status !== status) return false
    const searched = [row.name, row.name_hi, row.patient_id, row.fast, fastName(row)]
      .join(' ')
      .toLocaleLowerCase()
    return words.every((word) => searched.includes(word))
  })
}

const COMPARE: Record<PatientSort, (a: PatientRow, b: PatientRow, language: string) => number> = {
  chance: (a, b) => b.chance_of_low_during_fast.value - a.chance_of_low_during_fast.value,
  date: (a, b) => a.fast_date.localeCompare(b.fast_date),
  idfDar: (a, b) => b.idf_dar_total - a.idf_dar_total,
  name: (a, b, language) =>
    language === 'hi' ? a.name_hi.localeCompare(b.name_hi, 'hi') : a.name.localeCompare(b.name),
}

/** A sorted copy of the list. The highest risk comes first when the list is sorted by risk. */
export function sortPatients(rows: PatientRow[], sort: PatientSort, language: string): PatientRow[] {
  return [...rows].sort((a, b) => COMPARE[sort](a, b, language))
}

export type NextStepKey = 'test' | 'continue' | 'print'

export const NEXT_STEP_LABELS: Record<NextStepKey, string> = {
  test: 'patients.testPlan',
  continue: 'patients.continuePlan',
  print: 'patients.printPlan',
}

/** The screen on which the doctor continues the work for a patient. */
export function nextStep(status: PlanStatus): { key: NextStepKey; path: string } {
  if (status === 'approved') return { key: 'print', path: '/plan' }
  return { key: status === 'draft' ? 'continue' : 'test', path: '/simulator' }
}
