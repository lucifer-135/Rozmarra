import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import i18n from '@/i18n'
import { VirtualPatientPage } from '@/pages/VirtualPatientPage'
import fixtures from '@/test/fixtures.json'

vi.mock('echarts-for-react/esm/core', () => ({ default: () => <div data-testid="chart" /> }))

const PATIENT_DETAIL = {
  patient_id: 'SY-0002',
  source: 'synthetic',
  has_recorded_glucose: true,
  label: 'Ramesh Patel, Age 62',
  name: 'Ramesh Patel',
  name_hi: 'रमेश पटेल',
  age: 62,
  sex: 'male',
  city: 'Ahmedabad',
  language: 'hi',
  fast_word: 'व्रत',
  fasts_kept: ['navratri_one_meal'],
  occupation: 'Shopkeeper',
  years_with_diabetes: 14,
  hba1c_percent: 9.4,
  fasting_glucose_mg_dl: 155,
  egfr: 52,
  creatinine_mg_dl: 1.45,
  weight_kg: 74,
  height_cm: 168,
  bmi: 26.2,
  blood_pressure: '138/84 mm Hg',
  resting_heart_rate: 76,
  conditions: {
    hypertension: true,
    chronic_kidney_disease: true,
    heart_disease: 'stable',
  },
  medicines: [
    {
      name: 'glimepiride',
      display: 'Glimepiride',
      display_name_hi: 'ग्लिमेपिराइड',
      schedule: [{ time: '08:00', dose: 2, unit: 'mg' }],
    },
  ],
  cyp2c9: {
    genotype: '*1/*1',
    activity_score: 2,
    clearance_factor: 1,
    sentence: 'Usual genotype.',
  },
  planned_fast: {
    template_id: 'navratri_one_meal',
    date: '2026-10-15',
    date_text: '15 October 2026',
    note: '',
  },
  data_sources: [],
}

const IDF_DAR = {
  patient_id: 'SY-0002',
  total: 11,
  category: 'high',
  range: [11, 11],
  missing: [],
  note: 'Approximate for other fasts.',
  items: [
    {
      key: 'hypoglycaemia',
      label: 'Low blood sugar',
      points: 6.5,
      max_points: 6.5,
      detail: 'Unaware of low blood sugar',
      code: 'hypoglycaemia.unaware',
      params: {},
    },
    {
      key: 'hba1c_percent',
      label: 'HbA1c',
      points: 2,
      max_points: 2,
      detail: 'HbA1c 9.4% (above 9%)',
      code: 'hba1c_percent.above_9',
      params: { value: 9.4 },
    },
    {
      key: 'egfr',
      label: 'Kidney function (eGFR)',
      points: 2,
      max_points: 6.5,
      detail: 'eGFR 52 mL/min/1.73 m² (from 45 to 59)',
      code: 'egfr.from_45_to_59',
      params: { value: 52 },
    },
    {
      key: 'previous_fasting',
      label: 'Previous fasting experience',
      points: 0,
      max_points: 1,
      detail: 'Fallback custom English detail',
      code: 'unknown.code',
      params: {},
    },
  ],
}

function renderVirtualPatient(patientOverrides: Record<string, unknown> = {}) {
  const detail = { ...PATIENT_DETAIL, ...patientOverrides }
  const fetchMock = vi.fn(async (input: string) => {
    const path = input.split('?')[0]
    if (path === '/api/templates') return new Response(JSON.stringify(fixtures.templates))
    if (path === '/api/plan-options') return new Response(JSON.stringify(fixtures.options))
    if (path === '/api/patients/SY-0002') return new Response(JSON.stringify(detail))
    if (path === '/api/patients/SY-0002/idf-dar') return new Response(JSON.stringify(IDF_DAR))
    if (path === '/api/patients/SY-0002/twin') {
      return new Response(
        JSON.stringify({
          patient_id: 'SY-0002',
          donor: { patient_id: 'SH-01', dataset: 'ShanghaiT2DM', source: 'open' },
          parameters: [],
          fixed: {},
          fit_quality: {
            held_out_rmse_mg_dl: 30,
            held_out_mard_percent: 15,
            two_hour_forecast_rmse_mg_dl: 31,
            sentence: null,
          },
        }),
      )
    }
    if (path === '/api/patients/SY-0002/history') {
      return new Response(
        JSON.stringify({
          patient_id: 'SY-0002',
          source: 'synthetic',
          start: '2026-10-01',
          end: '2026-10-14',
          days: [{ date: '2026-10-01', date_text: '1 October 2026', glucose_readings: 200, mean_glucose_mg_dl: 150, lowest_glucose_mg_dl: 72, time_in_range_percent: 70, time_below_70_percent: 0, steps: 4000, mean_heart_rate: 72, sleep_hours: 7 }],
          summary: {
            days: 14,
            mean_glucose_mg_dl: 150,
            time_in_range_percent: 70,
            time_below_70_percent: 0,
            mean_daily_steps: 4000,
            mean_sleep_hours: 7,
          },
        }),
      )
    }
    if (path === '/api/patients/SY-0002/timeseries') {
      return new Response(
        JSON.stringify({
          patient_id: 'SY-0002',
          source: 'synthetic',
          signals: {
            glucose_cgm: { unit: 'mg/dL', times: [], values: [] },
            heart_rate: { unit: 'bpm', times: [], values: [] },
          },
          events: [],
        }),
      )
    }
    return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/patients/SY-0002']}>
        <Routes>
          <Route path="/patients/:id" element={<VirtualPatientPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(async () => {
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

test('shows a clinical summary card at the top with medicines, eGFR, and low blood sugar history when present', async () => {
  renderVirtualPatient()

  const summaryHeading = await screen.findByRole('heading', {
    name: 'Clinical summary at a glance',
  })
  const summaryCard = summaryHeading.closest('[data-slot="card"]') as HTMLElement
  expect(summaryCard).toHaveTextContent(/Glimepiride/i)
  expect(summaryCard).toHaveTextContent(/52 mL\/min\/1\.73 m²/)
  expect(summaryCard).toHaveTextContent(/Unaware of low blood sugar/)
})

test('translates IDF-DAR item details in Hindi using code and params and falls back to English detail', async () => {
  await i18n.changeLanguage('hi')
  renderVirtualPatient()

  expect(await screen.findAllByText('लो ब्लड शुगर का एहसास न होना')).not.toHaveLength(0)
  expect(screen.getByText('HbA1c 9.4% (9% से अधिक)')).toBeInTheDocument()
  expect(screen.getByText('eGFR 52 mL/min/1.73 m² (45 से 59 के बीच)')).toBeInTheDocument()
  expect(screen.getByText('Fallback custom English detail')).toBeInTheDocument()
  expect(screen.getByText('138/84 mm Hg')).toBeInTheDocument()
})

test('shows support at home for every patient regardless of age or frailty', async () => {
  const first = renderVirtualPatient({ support_at_home: true })
  let summaryHeading = await screen.findByRole('heading', { name: 'Clinical summary at a glance' })
  let summaryCard = summaryHeading.closest('[data-slot="card"]') as HTMLElement
  expect(summaryCard).toHaveTextContent(/Support at home: yes/)
  const recordHeading = screen.getByRole('heading', { name: 'Health record summary' })
  const recordCard = recordHeading.closest('[data-slot="card"]') as HTMLElement
  expect(recordCard).toHaveTextContent(/Support at home/)
  expect(recordCard).toHaveTextContent(/Yes/)
  first.unmount()

  const second = renderVirtualPatient({ support_at_home: false })
  summaryHeading = await screen.findByRole('heading', { name: 'Clinical summary at a glance' })
  summaryCard = summaryHeading.closest('[data-slot="card"]') as HTMLElement
  expect(summaryCard).toHaveTextContent(/Support at home: no/)
  second.unmount()

  renderVirtualPatient()
  summaryHeading = await screen.findByRole('heading', { name: 'Clinical summary at a glance' })
  summaryCard = summaryHeading.closest('[data-slot="card"]') as HTMLElement
  expect(summaryCard).toHaveTextContent(/Support at home: not recorded/)
})

test('displays the patient word for the fast in the active script only', async () => {
  const enView = renderVirtualPatient()
  const recordHeading = await screen.findByRole('heading', { name: 'Health record summary' })
  const recordCard = recordHeading.closest('[data-slot="card"]') as HTMLElement
  expect(recordCard).toHaveTextContent('Vrat')
  expect(recordCard).not.toHaveTextContent('व्रत')
  enView.unmount()

  await i18n.changeLanguage('hi')
  renderVirtualPatient()
  const hiRecordHeading = await screen.findByRole('heading', { name: 'स्वास्थ्य रिकॉर्ड का सारांश' })
  const hiRecordCard = hiRecordHeading.closest('[data-slot="card"]') as HTMLElement
  expect(hiRecordCard).toHaveTextContent('व्रत')
  expect(hiRecordCard).not.toHaveTextContent('Vrat')
})

test('labels twin fit errors as belonging to the donor twin when there are no recorded glucose readings', async () => {
  const withoutGlucose = renderVirtualPatient({ source: 'local', has_recorded_glucose: false })
  const twinHeading = await screen.findByRole('heading', { name: "Quality of the twin's fit" })
  const twinCard = twinHeading.closest('[data-slot="card"]') as HTMLElement
  expect(twinCard).toHaveTextContent(
    'These errors belong to the donor twin SH-01, not to this patient, because this patient has no recorded glucose readings.',
  )
  withoutGlucose.unmount()

  renderVirtualPatient({ has_recorded_glucose: true })
  const twinHeadingWith = await screen.findByRole('heading', { name: "Quality of the twin's fit" })
  const twinCardWith = twinHeadingWith.closest('[data-slot="card"]') as HTMLElement
  expect(twinCardWith).not.toHaveTextContent(/These errors belong to the donor twin/)
})

test('stacks IDF-DAR items as cards on phones so points and total score never clip', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query !== '(min-width: 768px)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })),
  )
  renderVirtualPatient()
  const idfHeading = await screen.findByRole('heading', { name: 'IDF-DAR 2021 risk score' })
  const idfCard = idfHeading.closest('[data-slot="card"]') as HTMLElement
  expect(idfCard.querySelector('table')).toBeNull()
  expect(idfCard).toHaveTextContent('Total score')
  expect(idfCard).toHaveTextContent('11')
})
