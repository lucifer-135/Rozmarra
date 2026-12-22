import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import App from './App'
import i18n from './i18n'
import fixtures from './test/fixtures.json'

vi.mock('echarts-for-react/esm/core', () => ({ default: () => <div data-testid="chart" /> }))

const FORM_OPTIONS = {
  templates: fixtures.templates.map((t) => ({
    id: t.id,
    name: t.name,
    short_name: t.short_name,
    name_hi: t.name_hi,
    word_hi: t.word_hi,
    fast_type: t.fast_type,
    water_allowed: t.water_allowed,
  })),
  medicines: fixtures.options.medicines.map((m) => ({
    ...m,
    medicine_class_label: m.medicine_class,
    usual_dose: m.standard_dose,
    allowed_times: ['08:00', '12:00', '20:00', '20:30'],
  })),
  cities: ['Delhi', 'Mumbai', 'Pune'],
  fast_words: [
    { value: 'व्रत', label: 'Vrat (व्रत)' },
    { value: 'उपवास', label: 'Upvas (उपवास)' },
    { value: 'रोज़ा', label: 'Roza (रोज़ा)' },
  ],
  enums: {
    sex: [
      { value: 'female', label: 'Female' },
      { value: 'male', label: 'Male' },
    ],
    language: [
      { value: 'en', label: 'English' },
      { value: 'hi', label: 'Hindi' },
    ],
    cyp2c9: [
      { value: '*1/*1', label: '*1/*1 (usual enzyme activity)' },
      { value: '*1/*3', label: '*1/*3 (reduced activity)' },
    ],
    heart_disease: [
      { value: 'none', label: 'No heart or blood vessel disease' },
      { value: 'stable', label: 'Stable heart or blood vessel disease' },
    ],
    hypoglycaemia: [
      { value: 'none', label: 'No episodes of low blood sugar' },
      { value: 'less_than_weekly', label: 'Episodes of low blood sugar less than once a week' },
    ],
    self_monitoring: [
      { value: 'as_needed', label: 'Self-monitoring is done as needed' },
      { value: 'less_than_needed', label: 'Self-monitoring is done less often than needed' },
    ],
    physical_labour: [
      { value: 'none', label: 'No intense physical work' },
      { value: 'moderate', label: 'Physical work of moderate intensity' },
    ],
    previous_fasting: [
      { value: 'neutral_or_positive', label: 'Previous fasting experience was neutral or positive' },
      { value: 'negative', label: 'Previous fasting experience was overall negative' },
    ],
    acute_complications: [
      { value: 'none', label: 'No DKA or HHS in the last 12 months' },
    ],
    pregnancy: [
      { value: 'not_pregnant', label: 'Not pregnant' },
    ],
  },
}

const LOCAL_PATIENT_ROW = {
  patient_id: 'LP-0001',
  label: 'M. K., Age 52',
  name: 'M. K.',
  name_hi: 'एम. के.',
  age: 52,
  source: 'local',
  has_recorded_glucose: false,
  fast: 'Karva Chauth',
  template_id: 'karva_chauth',
  fast_date: '2026-10-28',
  fast_date_text: '28 October 2026',
  idf_dar_total: 3.0,
  idf_dar_category: 'low',
  chance_of_low_during_fast: { value: 0.03, percent: 3, word: 'Low' },
  dehydration_caution: false,
  plan_status: 'not_started',
}

const LOCAL_PATIENT_DETAIL = {
  patient_id: 'LP-0001',
  source: 'local',
  has_recorded_glucose: false,
  label: 'M. K., Age 52',
  name: 'M. K.',
  name_hi: 'एम. के.',
  age: 52,
  sex: 'female',
  city: 'Pune',
  language: 'en',
  fast_word: 'व्रत',
  fasts_kept: ['karva_chauth'],
  occupation: 'Schoolteacher',
  years_with_diabetes: 9,
  hba1c_percent: 7.8,
  fasting_glucose_mg_dl: 138,
  egfr: 78,
  creatinine_mg_dl: 0.85,
  weight_kg: 64,
  height_cm: 158,
  blood_pressure: '128/80 mm Hg',
  bmi: 25.6,
  resting_heart_rate: 74,
  conditions: {
    hypertension: false,
    chronic_kidney_disease: false,
    heart_disease: 'none',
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
    sentence: 'This patient has the usual CYP2C9 genotype.',
  },
  planned_fast: {
    template_id: 'karva_chauth',
    date: '2026-10-28',
    date_text: '28 October 2026',
    note: '',
  },
  data_sources: [
    'The health record was entered by the doctor and stored locally.',
    'The twin uses the fitted parameters of the real patient 1001 from open data.',
    'This patient has no recorded glucose or smartwatch history.',
  ],
}

const LOCAL_PATIENT_RECORD = {
  given_name: 'M.',
  family_name: 'K.',
  given_name_hi: null,
  family_name_hi: null,
  sex: 'female',
  birth_date: '1974-05-12',
  city: 'Pune',
  language: 'en',
  fast_word: 'व्रत',
  fasts_kept: ['karva_chauth'],
  occupation: 'Schoolteacher',
  diagnosis_date: '2017-04-01',
  hba1c_percent: 7.8,
  fasting_glucose_mg_dl: 138,
  fasting_insulin_uu_ml: 10,
  creatinine_mg_dl: 0.85,
  egfr: 78,
  weight_kg: 64,
  height_cm: 158,
  systolic_bp: 128,
  diastolic_bp: 80,
  resting_heart_rate: 74,
  hypertension: false,
  chronic_kidney_disease: false,
  heart_disease: 'none',
  medicines: [{ name: 'glimepiride', schedule: [{ time: '08:00', dose: 2 }] }],
  cyp2c9: '*1/*1',
  hypoglycaemia: 'none',
  self_monitoring: 'as_needed',
  physical_labour: 'none',
  frail_or_impaired_cognition: false,
  support_at_home: true,
  previous_fasting: 'neutral_or_positive',
  acute_complications: 'none',
  pregnancy: 'not_pregnant',
  fast: { template_id: 'karva_chauth', date: '2026-10-28', note: '' },
}

type Handler = (body: unknown, url: URL) => unknown | { status: number; body: unknown }

function mockApi(extra: Record<string, Handler> = {}) {
  const calls: { method: string; path: string; body: unknown }[] = []
  const routes: Record<string, Handler> = {
    'GET /api/config': () => ({ mode: 'full', version: '0.1.0' }),
    'GET /api/health': () => ({ status: 'ok', service: 'Rozmarra API', version: '0.1.0' }),
    'GET /api/patients': () =>
      fixtures.patients.map((p) => ({ ...p, has_recorded_glucose: true })),
    'GET /api/templates': () => fixtures.templates,
    'GET /api/plan-options': () => fixtures.options,
    'GET /api/patient-form-options': () => FORM_OPTIONS,
    'GET /api/patients/SY-0001/plans/default': () => fixtures.plan,
    'GET /api/patients/SY-0001/plans': () => ({ status: 'not_started', plans: {} }),
    'POST /api/patients/SY-0001/compare': (body) => {
      const { plan_a, plan_b } = body as { plan_a: object; plan_b: object }
      return {
        plan_a: { ...fixtures.simulation, plan: plan_a },
        plan_b: { ...fixtures.simulation, plan: plan_b },
      }
    },
    ...extra,
  }
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const url = new URL(input, 'http://localhost')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, path: url.pathname, body })
    const handler = routes[`${method} ${url.pathname}`]
    if (!handler) return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
    const result = handler(body, url)
    if (result && typeof result === 'object' && 'status' in result && 'body' in result) {
      if (Number(result.status) === 204) return new Response(null, { status: 204 })
      return new Response(JSON.stringify(result.body), { status: Number(result.status) })
    }
    return new Response(JSON.stringify(result))
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(async () => {
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

test('the home page offers adding a patient and links to the workflow steps', async () => {
  mockApi()
  renderAt('/')
  expect(await screen.findByRole('link', { name: 'Add a patient' })).toHaveAttribute(
    'href',
    '/patients/new',
  )
  expect(
    screen.getAllByText(/research prototype and not a certified medical device/i).length,
  ).toBeGreaterThan(0)
  expect(screen.getByRole('link', { name: 'See the patient list' })).toHaveAttribute(
    'href',
    '/patients',
  )
  expect(screen.getByRole('link', { name: 'Add a patient on this computer' })).toHaveAttribute(
    'href',
    '/patients/new',
  )
})

test('the patient list labels synthetic and local patients and shows an empty state without local patients', async () => {
  mockApi()
  renderAt('/patients')
  expect(await screen.findByText('Ramesh Patel, Age 62')).toBeInTheDocument()
  expect(screen.getAllByText('Synthetic data')).toHaveLength(fixtures.patients.length)
  expect(screen.getByRole('link', { name: 'Add a patient' })).toHaveAttribute('href', '/patients/new')
  expect(screen.getByText(/No patients have been added on this computer yet\./)).toBeInTheDocument()
})

test('the patient list labels local patients as added on this computer', async () => {
  mockApi({
    'GET /api/patients': () => [
      ...fixtures.patients.map((p) => ({ ...p, has_recorded_glucose: true })),
      LOCAL_PATIENT_ROW,
    ],
  })
  renderAt('/patients')
  expect(await screen.findByText('M. K., Age 52')).toBeInTheDocument()
  expect(screen.getByText('Added on this computer')).toBeInTheDocument()
  expect(screen.queryByText(/No patients have been added on this computer yet\./)).not.toBeInTheDocument()
})

test('the patient form validates required and out-of-range fields in full sentences', async () => {
  const calls = mockApi()
  renderAt('/patients/new')
  expect(await screen.findByRole('heading', { level: 1, name: 'Add a patient' })).toBeInTheDocument()
  expect(
    screen.getByText(
      'Please do not enter a real name, address, phone number or hospital number. Data stays only on this computer.',
    ),
  ).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Save patient' }))
  expect(await screen.findByText("Please enter the patient's given name or initials.")).toBeInTheDocument()
  expect(screen.getByText("Please enter the patient's family name or initials.")).toBeInTheDocument()
  const givenInput = screen.getByLabelText('Given name or initials (required)')
  expect(givenInput).toHaveAttribute('aria-invalid', 'true')
  expect(givenInput).toHaveAttribute('aria-describedby')
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)

  const hba1c = screen.getByLabelText(/HbA1c/)
  await userEvent.clear(hba1c)
  await userEvent.type(hba1c, '25')
  const systolic = screen.getByLabelText(/Systolic blood pressure/)
  await userEvent.clear(systolic)
  await userEvent.type(systolic, '126')
  const diastolic = screen.getByLabelText(/Diastolic blood pressure/)
  await userEvent.clear(diastolic)
  await userEvent.type(diastolic, '140')
  await userEvent.click(screen.getByRole('button', { name: 'Save patient' }))
  expect(await screen.findByText('The HbA1c must be between 4 and 20%.')).toBeInTheDocument()
  expect(
    screen.getByText('The diastolic blood pressure must be lower than the systolic blood pressure.'),
  ).toBeInTheDocument()
})

test('submitting a valid new patient opens their overview and shows API 422 errors next to the field', async () => {
  let rejectOnce = true
  let created = false
  mockApi({
    'GET /api/patients': () =>
      created
        ? [...fixtures.patients.map((p) => ({ ...p, has_recorded_glucose: true })), LOCAL_PATIENT_ROW]
        : fixtures.patients.map((p) => ({ ...p, has_recorded_glucose: true })),
    'POST /api/patients': () => {
      if (rejectOnce) {
        rejectOnce = false
        return {
          status: 422,
          body: { detail: 'The eGFR must be between 5 and 150 mL/min/1.73 m².' },
        }
      }
      created = true
      return { status: 201, body: { patient_id: 'LP-0001' } }
    },
    'GET /api/patients/LP-0001': () => LOCAL_PATIENT_DETAIL,
    'GET /api/patients/LP-0001/idf-dar': () => ({
      patient_id: 'LP-0001',
      total: 3,
      category: 'low',
      range: [3, 3],
      missing: [],
      items: [],
      note: null,
    }),
    'GET /api/patients/LP-0001/twin': () => ({
      patient_id: 'LP-0001',
      donor: { patient_id: '1001', dataset: 'ShanghaiT2DM', source: 'real_open' },
      parameters: [],
      fixed: {},
      fit_quality: {
        held_out_rmse_mg_dl: 30.1,
        held_out_mard_percent: 18.2,
        two_hour_forecast_rmse_mg_dl: 24.5,
        sentence: null,
      },
    }),
  })

  renderAt('/patients/new')
  await screen.findByRole('heading', { level: 1, name: 'Add a patient' })
  await userEvent.type(screen.getByLabelText('Given name or initials (required)'), 'M.')
  await userEvent.type(screen.getByLabelText('Family name or initials (required)'), 'K.')
  await userEvent.selectOptions(screen.getByLabelText('Sex (required)'), 'female')
  await userEvent.type(screen.getByLabelText('Date of birth (required)'), '1974-05-12')
  await userEvent.selectOptions(screen.getByLabelText('City (required)'), 'Pune')
  await userEvent.click(screen.getByLabelText('Planned fast (required)'))
  await userEvent.click(
    await screen.findByRole('option', {
      name: 'Karva Chauth: no food or water from sunrise to moonrise',
    }),
  )
  await userEvent.type(screen.getByLabelText('Date of the fast (required)'), '2026-10-28')
  await userEvent.type(screen.getByLabelText('Date of diabetes diagnosis (required)'), '2017-04-01')
  await userEvent.type(screen.getByLabelText(/HbA1c/), '7.8')
  await userEvent.type(screen.getByLabelText(/Fasting glucose/), '138')
  await userEvent.type(screen.getByLabelText(/Kidney function \(eGFR/), '78')
  await userEvent.type(screen.getByLabelText(/Weight/), '64')
  await userEvent.type(screen.getByLabelText(/Height/), '158')
  await userEvent.type(screen.getByLabelText(/Systolic blood pressure/), '128')
  await userEvent.type(screen.getByLabelText(/Diastolic blood pressure/), '80')
  await userEvent.type(screen.getByLabelText(/Resting heart rate/), '74')
  for (const [label, option] of [
    ['Heart and blood vessel disease', 'No heart or blood vessel disease'],
    ['Low blood sugar history', 'No episodes of low blood sugar'],
    ['Self-monitoring of blood glucose', 'Self-monitoring is done as needed'],
    ['Physical work during the fast', 'No intense physical work'],
    ['Previous fasting experience', 'Previous fasting experience was neutral or positive'],
    [/Acute complications/, 'No DKA or HHS in the last 12 months'],
    ['Pregnancy', 'Not pregnant'],
  ] as const) {
    await userEvent.click(screen.getByLabelText(label))
    await userEvent.click(await screen.findByRole('option', { name: option }))
  }
  await userEvent.click(screen.getByRole('button', { name: 'Add a medicine' }))
  expect(screen.getByText('Medicine dose 1')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Save patient' }))

  expect(
    await screen.findByText('The eGFR must be between 5 and 150 mL/min/1.73 m².'),
  ).toBeInTheDocument()
  expect(screen.getByLabelText(/Kidney function \(eGFR/)).toHaveAttribute('aria-invalid', 'true')

  await userEvent.click(screen.getByRole('button', { name: 'Save patient' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'M. K., Age 52' })).toBeInTheDocument()
}, 15_000)

test('edit and delete are shown only for local patients and monitor tab is hidden without recorded glucose', async () => {
  const calls = mockApi({
    'GET /api/patients': () => [
      ...fixtures.patients.map((p) => ({ ...p, has_recorded_glucose: true })),
      LOCAL_PATIENT_ROW,
    ],
    'GET /api/patients/SY-0001': () => ({
      ...LOCAL_PATIENT_DETAIL,
      patient_id: 'SY-0001',
      source: 'synthetic',
      has_recorded_glucose: true,
      name: 'Sunita Sharma',
      name_hi: 'सुनीता शर्मा',
    }),
    'GET /api/patients/SY-0001/idf-dar': () => ({
      patient_id: 'SY-0001',
      total: 2.5,
      category: 'low',
      range: [2.5, 2.5],
      missing: [],
      items: [],
      note: null,
    }),
    'GET /api/patients/SY-0001/twin': () => ({
      patient_id: 'SY-0001',
      donor: { patient_id: '1001', dataset: 'ShanghaiT2DM', source: 'real_open' },
      parameters: [],
      fixed: {},
      fit_quality: {
        held_out_rmse_mg_dl: 30,
        held_out_mard_percent: 18,
        two_hour_forecast_rmse_mg_dl: 24,
        sentence: null,
      },
    }),
    'GET /api/patients/LP-0001': () => LOCAL_PATIENT_DETAIL,
    'GET /api/patients/LP-0001/record': () => LOCAL_PATIENT_RECORD,
    'GET /api/patients/LP-0001/idf-dar': () => ({
      patient_id: 'LP-0001',
      total: 3,
      category: 'low',
      range: [3, 3],
      missing: [],
      items: [],
      note: null,
    }),
    'GET /api/patients/LP-0001/twin': () => ({
      patient_id: 'LP-0001',
      donor: { patient_id: '1001', dataset: 'ShanghaiT2DM', source: 'real_open' },
      parameters: [],
      fixed: {},
      fit_quality: {
        held_out_rmse_mg_dl: 30,
        held_out_mard_percent: 18,
        two_hour_forecast_rmse_mg_dl: 24,
        sentence: null,
      },
    }),
    'DELETE /api/patients/LP-0001': () => ({ status: 204, body: null }),
  })

  const syntheticView = renderAt('/patients/SY-0001')
  expect(await screen.findByRole('heading', { level: 1, name: 'Sunita Sharma, Age 54' })).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Live fasting monitor' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Edit patient' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Delete patient' })).not.toBeInTheDocument()
  syntheticView.unmount()

  renderAt('/patients/LP-0001')
  expect(await screen.findByRole('heading', { level: 1, name: 'M. K., Age 52' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Edit patient' })).toHaveAttribute(
    'href',
    '/patients/LP-0001/edit',
  )
  expect(screen.queryByRole('link', { name: 'Live fasting monitor' })).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Delete patient' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByRole('heading', { name: 'Delete M. K.?' })).toBeInTheDocument()
  expect(within(dialog).getByText(/cannot be undone/i)).toBeInTheDocument()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete patient' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/patients/LP-0001')).toBe(true))
  expect(await screen.findByRole('heading', { level: 1, name: 'Patients who plan to fast' })).toBeInTheDocument()
  expect(screen.getByText('M. K. was deleted from this computer.')).toBeInTheDocument()
})

test('editing a local patient updates the record and synthetic patients cannot be edited', async () => {
  const calls = mockApi({
    'GET /api/patients': () => [
      ...fixtures.patients.map((p) => ({ ...p, has_recorded_glucose: true })),
      LOCAL_PATIENT_ROW,
    ],
    'GET /api/patients/LP-0001/record': () => LOCAL_PATIENT_RECORD,
    'PUT /api/patients/LP-0001': () => ({ patient_id: 'LP-0001' }),
    'GET /api/patients/LP-0001': () => LOCAL_PATIENT_DETAIL,
    'GET /api/patients/LP-0001/idf-dar': () => ({
      patient_id: 'LP-0001',
      total: 3,
      category: 'low',
      range: [3, 3],
      missing: [],
      items: [],
      note: null,
    }),
    'GET /api/patients/LP-0001/twin': () => ({
      patient_id: 'LP-0001',
      donor: { patient_id: '1001', dataset: 'ShanghaiT2DM', source: 'real_open' },
      parameters: [],
      fixed: {},
      fit_quality: {
        held_out_rmse_mg_dl: 30,
        held_out_mard_percent: 18,
        two_hour_forecast_rmse_mg_dl: 24,
        sentence: null,
      },
    }),
  })

  const synEdit = renderAt('/patients/SY-0001/edit')
  expect(await screen.findByText(/Synthetic demonstration patients cannot be changed\./)).toBeInTheDocument()
  synEdit.unmount()

  renderAt('/patients/LP-0001/edit')
  expect(await screen.findByRole('heading', { level: 1, name: 'Edit patient' })).toBeInTheDocument()
  const occ = screen.getByLabelText('Occupation (optional)')
  expect(occ).toHaveValue('Schoolteacher')
  await userEvent.clear(occ)
  await userEvent.type(occ, 'Accountant')
  await userEvent.click(screen.getByRole('button', { name: 'Save patient' }))
  await waitFor(() =>
    expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/patients/LP-0001')).toBe(true),
  )
  expect(await screen.findByRole('heading', { level: 1, name: 'M. K., Age 52' })).toBeInTheDocument()
})

test('opening the monitor directly without recorded glucose shows a short sentence instead of an error', async () => {
  mockApi({
    'GET /api/patients': () => [
      ...fixtures.patients.map((p) => ({ ...p, has_recorded_glucose: true })),
      LOCAL_PATIENT_ROW,
    ],
  })
  renderAt('/patients/LP-0001/monitor')
  expect(await screen.findByText(/no recorded glucose/i)).toBeInTheDocument()
})

test('research mode hides the monitor tab, approval button and text message', async () => {
  const approvedPlan = {
    ...fixtures.plan,
    status: 'approved',
    approved_by: 'Meera Iyer',
    approved_on: '2026-10-13',
  }
  const calls = mockApi({
    'GET /api/config': () => ({ mode: 'research', version: '0.1.0' }),
    'GET /api/patients/SY-0001/plans': () => ({
      status: 'approved',
      plans: { 'plan-b': approvedPlan },
    }),
  })

  const simView = renderAt('/patients/SY-0001/simulator')
  expect(await screen.findByText(/With Plan A, the predicted lowest glucose is/)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Live fasting monitor' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Approve this plan/ })).not.toBeInTheDocument()
  simView.unmount()

  renderAt('/patients/SY-0001/plan')
  expect(await screen.findByTitle('Patient fasting plan in English')).toBeInTheDocument()
  expect(screen.queryByText(/SMS or WhatsApp/)).not.toBeInTheDocument()
  expect(calls.filter((c) => c.path.endsWith('/document'))).toHaveLength(0)
})

test('a new patient form starts empty for clinical values, marks required fields, and collapses optional details', async () => {
  mockApi()
  renderAt('/patients/new')
  await screen.findByRole('heading', { level: 1, name: 'Add a patient' })

  expect(screen.getByLabelText('Sex (required)')).toHaveValue('')
  expect(screen.getByLabelText('City (required)')).toHaveValue('')
  expect(screen.getByLabelText('Date of birth (required)')).toHaveValue('')
  expect(screen.getByLabelText('Date of the fast (required)')).toHaveValue('')
  expect(screen.getByLabelText('Date of diabetes diagnosis (required)')).toHaveValue('')
  expect(screen.getByLabelText(/HbA1c \(%, required\)/)).toHaveValue(null)
  expect(screen.getByLabelText(/Fasting glucose \(mg\/dL, required\)/)).toHaveValue(null)
  expect(screen.getByLabelText(/Kidney function \(eGFR, mL\/min\/1\.73 m², required\)/)).toHaveValue(null)
  expect(screen.getByLabelText(/Weight \(kg, required\)/)).toHaveValue(null)
  expect(screen.getByLabelText(/Height \(cm, required\)/)).toHaveValue(null)
  expect(screen.getByLabelText(/Systolic blood pressure \(mm Hg, required\)/)).toHaveValue(null)
  expect(screen.getByLabelText(/Diastolic blood pressure \(mm Hg, required\)/)).toHaveValue(null)
  expect(screen.getByLabelText(/Resting heart rate \(beats per minute, required\)/)).toHaveValue(null)
  expect(screen.getByLabelText('Planned fast (required)')).toHaveTextContent('Please choose an option')
  expect(screen.getByLabelText('Heart and blood vessel disease')).toHaveTextContent('Please choose an option')
  expect(screen.getByLabelText('Low blood sugar history')).toHaveTextContent('Please choose an option')
  expect(screen.getByLabelText('Self-monitoring of blood glucose')).toHaveTextContent('Please choose an option')
  expect(screen.getByLabelText('Physical work during the fast')).toHaveTextContent('Please choose an option')
  expect(screen.getByLabelText('Previous fasting experience')).toHaveTextContent('Please choose an option')
  expect(screen.getByLabelText(/Acute complications/)).toHaveTextContent('Please choose an option')
  expect(screen.getByLabelText('Pregnancy')).toHaveTextContent('Please choose an option')
  expect(screen.getByText('No usual medicines are listed yet.')).toBeInTheDocument()

  const summary = screen.getByText('More details (optional)')
  const details = summary.closest('details')
  expect(details).not.toBeNull()
  expect(details).not.toHaveAttribute('open')
  for (const checkbox of within(details!).getAllByRole('checkbox')) {
    expect(checkbox).not.toBeChecked()
  }
})

test('usual-fast checkboxes use full template names so no two labels are the same, and dates echo in full with computed years', async () => {
  mockApi()
  renderAt('/patients/new')
  await screen.findByRole('heading', { level: 1, name: 'Add a patient' })

  await userEvent.click(screen.getByText('More details (optional)'))
  const checkboxes = screen.getAllByRole('checkbox', { name: /Navratri/ })
  expect(checkboxes).toHaveLength(2)
  expect(
    screen.getByRole('checkbox', { name: 'Navratri: one meal a day in the evening' }),
  ).toBeInTheDocument()
  expect(
    screen.getByRole('checkbox', {
      name: 'Navratri: fruit and milk during the day, with a vrat meal in the evening',
    }),
  ).toBeInTheDocument()

  await userEvent.type(screen.getByLabelText('Date of the fast (required)'), '2026-10-28')
  expect(screen.getByText('The date is 28 October 2026.')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Date of birth (required)'), '1974-05-12')
  expect(
    screen.getByText("The date is 12 May 1974. The patient's age on the date of the fast is 52 years."),
  ).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Date of diabetes diagnosis (required)'), '2018-04-01')
  expect(
    screen.getByText('The date is 1 April 2018. That is 8 years since diagnosis.'),
  ).toBeInTheDocument()
})

test('failed submit moves focus to the error summary with links to each invalid field, and risk-factor selects use wrapping controls with translated enums', async () => {
  mockApi()
  renderAt('/patients/new')
  await screen.findByRole('heading', { level: 1, name: 'Add a patient' })

  const heartSelect = screen.getByLabelText('Heart and blood vessel disease')
  expect(heartSelect).toHaveAttribute('role', 'combobox')

  await userEvent.click(screen.getByRole('button', { name: 'Save patient' }))

  const summary = await screen.findByRole('alert', {
    name: 'Please check the highlighted fields and correct the errors below.',
  })
  expect(summary).toHaveFocus()
  const givenInput = screen.getByLabelText('Given name or initials (required)')
  const givenLink = within(summary).getByRole('link', { name: /Given name or initials/ })
  expect(givenLink).toHaveAttribute('href', `#${givenInput.id}`)

  const fastTemplateTrigger = screen.getByLabelText('Planned fast (required)')
  expect(fastTemplateTrigger).toHaveAttribute('aria-invalid', 'true')
  expect(fastTemplateTrigger).toHaveAttribute('aria-describedby')
})

test('patient list groups local patients first and synthetic patients second, shows high IDF-DAR warning and no-glucose note, and shows chance intervals', async () => {
  mockApi({
    'GET /api/patients': () => [
      {
        ...fixtures.patients[0],
        has_recorded_glucose: true,
        chance_of_low_during_fast: {
          ...fixtures.patients[0].chance_of_low_during_fast,
          interval: [0.03, 0.12],
        },
      },
      ...fixtures.patients.slice(1).map((p) => ({ ...p, has_recorded_glucose: true })),
      LOCAL_PATIENT_ROW,
    ],
  })
  renderAt('/patients')

  const localHeading = await screen.findByRole('heading', {
    level: 2,
    name: 'Patients added on this computer',
  })
  const syntheticHeading = screen.getByRole('heading', {
    level: 2,
    name: 'Synthetic demonstration patients',
  })
  expect(
    localHeading.compareDocumentPosition(syntheticHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()

  // One sentence above the group explains the caution, and a badge marks each patient it concerns.
  const highScoreLowChance = fixtures.patients.filter(
    (p) => p.idf_dar_category === 'high' && p.chance_of_low_during_fast.word === 'Low',
  )
  expect(highScoreLowChance.length).toBeGreaterThan(0)
  expect(
    screen.getByText(
      /high IDF-DAR score\. Please review (them|this patient) even though the estimated chance is low\./,
    ),
  ).toBeInTheDocument()
  expect(screen.getAllByText('Please review')).toHaveLength(highScoreLowChance.length)
  const ramesh = screen.getByText('Ramesh Patel, Age 62').closest('tr')!
  expect(within(ramesh).getByText('Please review')).toBeInTheDocument()
  const sunita = screen.getByText('Sunita Sharma, Age 54').closest('tr')!
  expect(within(sunita).queryByText('Please review')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Test a fasting plan for M. K.' })).toHaveTextContent(
    'Test a fasting plan',
  )
  expect(
    screen.getByRole('link', { name: 'Test a fasting plan for Ramesh Patel' }),
  ).toHaveTextContent('Test a fasting plan')
  expect(screen.getByText(/3% to 12%/)).toBeInTheDocument()
  expect(
    screen.getByText('The chance was estimated without recorded glucose readings.'),
  ).toBeInTheDocument()
})

test('patient list renders stacked cards with all columns and caption above on phone screens', async () => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query !== '(min-width: 1360px)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })),
  )
  mockApi({
    'GET /api/patients': () => [
      ...fixtures.patients.map((p) => ({ ...p, has_recorded_glucose: true })),
      LOCAL_PATIENT_ROW,
    ],
  })
  renderAt('/patients')

  expect(await screen.findByText('Ramesh Patel, Age 62')).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
  const caption = screen.getByText(
    'This list includes synthetic demonstration patients and patients added on this computer. The chance of low blood sugar is for the whole fast.',
  )
  const localHeading = screen.getByRole('heading', {
    level: 2,
    name: 'Patients added on this computer',
  })
  expect(
    caption.compareDocumentPosition(localHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(screen.getAllByText('Chance of low blood sugar').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Fast and date').length).toBeGreaterThan(0)
  expect(screen.getAllByText('IDF-DAR risk').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Plan status').length).toBeGreaterThan(0)
  expect(screen.getAllByText('Cautions').length).toBeGreaterThan(0)
})

test('patient form translates enums and fast words in the active script only, preserves stable medicine error keys, and warns on beforeunload when dirty', async () => {
  mockApi()
  renderAt('/patients/new')
  await screen.findByRole('heading', { level: 1, name: 'Add a patient' })

  // Fast word options show Latin script only in English, and Devanagari only in Hindi.
  await userEvent.click(screen.getByText('More details (optional)'))
  const fastWordSelect = screen.getByLabelText('Word for the fast (optional)')
  expect(within(fastWordSelect).getByRole('option', { name: 'Vrat' })).toBeInTheDocument()
  expect(within(fastWordSelect).queryByRole('option', { name: /व्रत/ })).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'हिन्दी' }))
  const hiFastWordSelect = screen.getByLabelText('उपवास के लिए शब्द (वैकल्पिक)')
  expect(within(hiFastWordSelect).getByRole('option', { name: 'व्रत' })).toBeInTheDocument()
  expect(within(hiFastWordSelect).queryByRole('option', { name: /Vrat/ })).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'English' }))

  // Clean form does not trigger beforeunload; dirty form triggers beforeunload prevention.
  const unloadClean = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unloadClean)
  expect(unloadClean.defaultPrevented).toBe(false)

  await userEvent.click(screen.getByLabelText('Heart and blood vessel disease'))
  await userEvent.click(await screen.findByRole('option', { name: 'No heart or blood vessel disease' }))
  await userEvent.click(screen.getByRole('button', { name: 'हिन्दी' }))
  expect(screen.getByLabelText('दिल और रक्त वाहिकाओं की बीमारी')).toHaveTextContent(
    'दिल या रक्त वाहिकाओं की कोई बीमारी नहीं',
  )
  await userEvent.click(screen.getByRole('button', { name: 'English' }))

  await userEvent.type(screen.getByLabelText('Given name or initials (required)'), 'A.')
  const unloadDirty = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unloadDirty)
  expect(unloadDirty.defaultPrevented).toBe(true)

  // Removing medicine row 1 keeps medicine row 2's validation error intact.
  await userEvent.click(screen.getByRole('button', { name: 'Add a medicine' }))
  await userEvent.click(screen.getByRole('button', { name: 'Add a medicine' }))
  const doseInputs = screen.getAllByLabelText(/Dose \(/)
  await userEvent.clear(doseInputs[1])
  await userEvent.type(doseInputs[1], '0')
  await userEvent.click(screen.getByRole('button', { name: 'Save patient' }))
  expect(await screen.findByText('The dose of Acarbose must be above 0 mg.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Remove medicine dose 1' }))
  expect(screen.getByText('The dose of Acarbose must be above 0 mg.')).toBeInTheDocument()
}, 15_000)

test('add-patient form requires city and all seven risk factors while edit form keeps saved values', async () => {
  mockApi({
    'GET /api/patients': () => [LOCAL_PATIENT_ROW],
    'GET /api/patients/LP-0001/record': () => LOCAL_PATIENT_RECORD,
  })
  const addView = renderAt('/patients/new')
  await screen.findByRole('heading', { level: 1, name: 'Add a patient' })
  await userEvent.click(screen.getByRole('button', { name: 'Save patient' }))
  const summary = await screen.findByRole('alert', {
    name: 'Please check the highlighted fields and correct the errors below.',
  })
  expect(within(summary).getByRole('link', { name: /City/ })).toBeInTheDocument()
  expect(within(summary).getByRole('link', { name: /Heart and blood vessel disease/ })).toBeInTheDocument()
  expect(within(summary).getByRole('link', { name: /Low blood sugar history/ })).toBeInTheDocument()
  expect(within(summary).getByRole('link', { name: /Self-monitoring of blood glucose/ })).toBeInTheDocument()
  expect(within(summary).getByRole('link', { name: /Physical work during the fast/ })).toBeInTheDocument()
  expect(within(summary).getByRole('link', { name: /Previous fasting experience/ })).toBeInTheDocument()
  expect(within(summary).getByRole('link', { name: /Acute complications/ })).toBeInTheDocument()
  expect(within(summary).getByRole('link', { name: /Pregnancy/ })).toBeInTheDocument()
  addView.unmount()

  renderAt('/patients/LP-0001/edit')
  await screen.findByRole('heading', { level: 1, name: 'Edit patient' })
  expect(screen.getByLabelText('City (required)')).toHaveValue('Pune')
  expect(screen.getByLabelText('Heart and blood vessel disease')).toHaveTextContent(
    'No heart or blood vessel disease',
  )
  expect(screen.getByLabelText('Pregnancy')).toHaveTextContent('Not pregnant')
})

test('suggests chronic kidney disease when eGFR is below 60 and hypertension when BP is 140/90 or higher without auto-ticking', async () => {
  mockApi()
  renderAt('/patients/new')
  await screen.findByRole('heading', { level: 1, name: 'Add a patient' })

  const noteText = 'The values entered suggest this condition. Please check this box if it applies.'
  expect(screen.queryByText(noteText)).not.toBeInTheDocument()

  await userEvent.type(screen.getByLabelText(/Kidney function \(eGFR/), '52')
  const ckdCheckbox = screen.getByRole('checkbox', { name: 'Chronic kidney disease' })
  expect(ckdCheckbox).not.toBeChecked()
  expect(screen.getAllByText(noteText)).toHaveLength(1)
  await userEvent.click(ckdCheckbox)
  expect(screen.queryByText(noteText)).not.toBeInTheDocument()

  await userEvent.type(screen.getByLabelText(/Systolic blood pressure/), '145')
  const htnCheckbox = screen.getByRole('checkbox', { name: 'High blood pressure (hypertension)' })
  expect(htnCheckbox).not.toBeChecked()
  expect(screen.getAllByText(noteText)).toHaveLength(1)
  await userEvent.click(htnCheckbox)
  expect(screen.queryByText(noteText)).not.toBeInTheDocument()
})

test('warns about unsaved changes on in-app navigation when the form is dirty', async () => {
  mockApi()
  renderAt('/patients/new')
  await screen.findByRole('heading', { level: 1, name: 'Add a patient' })

  await userEvent.type(screen.getByLabelText('Given name or initials (required)'), 'A.')

  for (const link of ['Cancel', 'Back to the list of patients']) {
    await userEvent.click(screen.getByRole('link', { name: link }))
    const question = await screen.findByRole('dialog')
    expect(question).toHaveTextContent(/unsaved changes/)
    await userEvent.click(within(question).getByRole('button', { name: 'Stay on this page' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Add a patient' })).toBeInTheDocument()
    expect(screen.getByLabelText('Given name or initials (required)')).toHaveValue('A.')
  }

  await userEvent.click(screen.getByRole('link', { name: 'Home' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Leave without saving' }))
  expect(await screen.findByRole('heading', { level: 1, name: /Test a fasting plan/ })).toBeInTheDocument()
})

test('the form shows what each section still needs and reports a value out of range at once', async () => {
  mockApi()
  renderAt('/patients/new')
  await screen.findByRole('heading', { level: 1, name: 'Add a patient' })
  expect(document.title).toBe('Add a patient | Rozmarra')

  const sections = screen.getByRole('navigation', { name: 'Sections of this form' })
  const fastSection = within(sections).getByRole('link', { name: /The fast/ })
  expect(fastSection).toHaveTextContent('2 items are still needed')
  // A patient without medicines is allowed, so this section starts complete.
  expect(within(sections).getByRole('link', { name: /Medicines/ })).toHaveTextContent(
    'This section is complete',
  )

  const hba1c = screen.getByLabelText('HbA1c (%, required)')
  await userEvent.click(hba1c)
  await userEvent.tab()
  expect(hba1c).not.toHaveAttribute('aria-invalid')
  await userEvent.type(hba1c, '45')
  await userEvent.tab()
  await waitFor(() => expect(hba1c).toHaveAttribute('aria-invalid', 'true'))
  // The list of all problems appears only after the doctor tries to save.
  expect(screen.getAllByRole('alert')).toHaveLength(1)

  await userEvent.clear(hba1c)
  await userEvent.type(hba1c, '7.5')
  expect(hba1c).not.toHaveAttribute('aria-invalid')

  await userEvent.click(fastSection)
  expect(document.activeElement).toHaveTextContent(/^The fast/)
})
