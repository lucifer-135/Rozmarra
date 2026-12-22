import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import i18n from '@/i18n'
import { SimulatorPage } from '@/pages/SimulatorPage'
import fixtures from '@/test/fixtures.json'

vi.mock('echarts-for-react/esm/core', () => ({ default: () => <div data-testid="chart" /> }))

type Handler = (body: unknown) => unknown | { status: number; body: unknown }

function mockApi(extra: Record<string, Handler> = {}) {
  const routes: Record<string, Handler> = {
    'GET /api/config': () => ({ mode: 'full', version: '0.1.0' }),
    'GET /api/templates': () => fixtures.templates,
    'GET /api/plan-options': () => fixtures.options,
    'GET /api/patients/SY-0001/plans/default': () => fixtures.plan,
    'GET /api/patients/SY-0001/plans': () => ({ status: 'not_started', plans: {} }),
    'PUT /api/patients/SY-0001/plans/plan-a': (body) => body,
    'PUT /api/patients/SY-0001/plans/plan-b': (body) => body,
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
    const path = input.split('?')[0]
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const handler = routes[`${method} ${path}`]
    if (!handler) return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
    const result = handler(body)
    if (result && typeof result === 'object' && 'status' in result && 'body' in result) {
      return new Response(JSON.stringify(result.body), { status: Number(result.status) })
    }
    return new Response(JSON.stringify(result))
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderSimulator() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/patients/SY-0001/simulator']}>
        <Routes>
          <Route path="/patients/:id/simulator" element={<SimulatorPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(async () => {
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

test('shows the sulfonylurea note and disables testing when plans differ only in a sulfonylurea dose', async () => {
  mockApi()
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  const panel = screen.getByRole('tabpanel')
  expect(
    within(panel).getByText(
      'The virtual patient cannot yet estimate the effect of a change in sulfonylurea dose. Please judge such a change clinically.',
    ),
  ).toBeInTheDocument()

  await userEvent.click(screen.getByRole('tab', { name: /Plan B/ }))
  const planBPanel = screen.getByRole('tabpanel')
  const dose = within(planBPanel).getByLabelText('Dose, Glimepiride')
  await userEvent.clear(dose)
  await userEvent.type(dose, '1')

  expect(screen.getByRole('button', { name: 'Test and compare both plans' })).toBeDisabled()
  expect(
    screen.getAllByText(
      'The virtual patient cannot yet estimate the effect of a change in sulfonylurea dose. Please judge such a change clinically.',
    ).length,
  ).toBeGreaterThanOrEqual(2)
})

test('shows API comparison errors without Try again, and offers Try again only for network errors', async () => {
  mockApi({
    'GET /api/patients/SY-0001/plans': () => ({
      status: 'draft',
      plans: { 'plan-a': fixtures.plan, 'plan-b': fixtures.plan_b },
    }),
    'POST /api/patients/SY-0001/compare': () => ({
      status: 422,
      body: { detail: 'The twin cannot yet estimate the effect of a sulfonylurea dose change.' },
    }),
  })
  renderSimulator()

  expect(await screen.findByText('The plans could not be compared.')).toBeInTheDocument()
  expect(
    screen.getByText('The twin cannot yet estimate the effect of a sulfonylurea dose change.'),
  ).toBeInTheDocument()
  expect(screen.queryByText('The data could not be loaded.')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
})

test('offers Try again when the compare request fails with a network error', async () => {
  mockApi({
    'POST /api/patients/SY-0001/compare': () => {
      throw new TypeError('Failed to fetch')
    },
  })
  renderSimulator()

  expect(await screen.findByText('The plans could not be compared.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
})

test('rejects zero/negative doses, negative carbohydrates, and non-increasing activity times with full sentences', async () => {
  mockApi()
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  const panel = screen.getByRole('tabpanel')
  const dose = within(panel).getByLabelText('Dose, Glimepiride')
  await userEvent.clear(dose)
  await userEvent.type(dose, '0')
  expect(await screen.findByText('The dose must be above 0 mg.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Test and compare both plans' })).toBeDisabled()

  const carbs = within(panel).getByLabelText('Carbohydrate, Sargi before sunrise')
  await userEvent.clear(carbs)
  await userEvent.type(carbs, '-5')
  expect(await screen.findByText('The carbohydrate amount must be 0 g or more.')).toBeInTheDocument()

  const activityEnd = within(panel).getByLabelText('Evening puja and household work, End: time')
  fireEvent.change(activityEnd, { target: { value: '17:00' } })
  expect(await screen.findByText('The activity must end after it starts.')).toBeInTheDocument()
})

test('marks the tab that has errors and names it in the disabled-button message', async () => {
  mockApi()
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  await userEvent.click(screen.getByRole('tab', { name: /Plan B/ }))
  const doseB = within(screen.getByRole('tabpanel')).getByLabelText('Dose, Glimepiride')
  await userEvent.clear(doseB)
  await userEvent.type(doseB, '0')

  await userEvent.click(screen.getByRole('tab', { name: /Plan A/ }))
  expect(screen.getByRole('tab', { name: /Plan B has errors/ })).toBeInTheDocument()
  expect(
    screen.getByText('Please correct the marked fields in Plan B before you test the plans.'),
  ).toBeInTheDocument()
})

test('places the approval buttons after the comparison and uncertainty explanation, not in chart headers', async () => {
  mockApi({
    'GET /api/patients/SY-0001/plans': () => ({
      status: 'draft',
      plans: { 'plan-a': fixtures.plan, 'plan-b': fixtures.plan_b },
    }),
  })
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  const explainBand = screen.getByText(/The shaded band shows the range/)
  const buttons = screen.getAllByRole('button', { name: /Approve this plan/ })
  expect(buttons).toHaveLength(2)
  for (const button of buttons) {
    const order = explainBand.compareDocumentPosition(button)
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  }

  const planChartHeading = screen.getByRole('heading', { name: 'Plan A: usual medicines' })
  const planChartSection = planChartHeading.closest('section')!
  expect(within(planChartSection).queryByRole('button', { name: /Approve this plan/ })).toBeNull()
})

test('approval dialog requires at least 3 characters and keeps an existing title', async () => {
  mockApi({
    'GET /api/patients/SY-0001/plans': () => ({
      status: 'draft',
      plans: { 'plan-a': fixtures.plan, 'plan-b': fixtures.plan_b },
    }),
    'POST /api/patients/SY-0001/plans/plan-b/approve': (body) => {
      const { plan, doctor_name } = body as { plan: object; doctor_name: string }
      return {
        plan: { ...plan, status: 'approved', approved_by: doctor_name, approved_on: '2026-10-13' },
        approval_text: `Approved by ${doctor_name} on 13 October 2026`,
      }
    },
  })
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  await userEvent.click(screen.getByRole('button', { name: /Approve this plan \(Plan B/ }))
  const dialog = await screen.findByRole('dialog')
  const input = within(dialog).getByLabelText('Name of the doctor')
  const confirm = within(dialog).getByRole('button', { name: 'Approve the plan' })

  await userEvent.type(input, 'Dr A')
  expect(confirm).toBeDisabled()
  expect(
    within(dialog).getByText("Please enter a name of at least 3 characters for the doctor's name."),
  ).toBeInTheDocument()

  await userEvent.clear(input)
  await userEvent.type(input, 'Prof. Verma')
  expect(confirm).toBeEnabled()
  await userEvent.click(confirm)

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByText('Approved by Prof. Verma on 13 October 2026')).toBeInTheDocument()
  expect(screen.queryByText(/Dr Prof\. Verma/)).not.toBeInTheDocument()
})

test('shows day labels and sorts chronologically when a plan spans more than one day', async () => {
  const multiDayPlan = {
    ...fixtures.plan,
    date: '2026-10-15',
    fast_start: '2026-10-14T20:00:00',
    fast_end: '2026-10-15T19:30:00',
    meals: [
      {
        time: '2026-10-15T19:30:00',
        label: 'Evening vrat meal',
        label_hi: 'शाम का व्रत भोजन',
        food_category: 'mixed',
        carbs_g: 70,
        breaks_fast: true,
      },
      {
        time: '2026-10-14T19:30:00',
        label: 'Dinner before fast',
        label_hi: 'उपवास से पहले रात का भोजन',
        food_category: 'mixed',
        carbs_g: 60,
        breaks_fast: false,
      },
    ],
    medicines: [
      {
        name: 'glimepiride',
        dose: 2,
        time: '2026-10-16T08:00:00',
        usual_dose: 2,
        usual_time: '2026-10-15T08:00:00',
      },
      {
        name: 'glimepiride',
        dose: 2,
        time: '2026-10-15T08:00:00',
        usual_dose: 2,
        usual_time: '2026-10-15T08:00:00',
      },
    ],
  }
  const multiSim = {
    ...fixtures.simulation,
    plan: multiDayPlan,
    markers: {
      ...fixtures.simulation.markers,
      fast: { start: '2026-10-14T20:00', end: '2026-10-15T19:30', water_allowed: true, hours: 23.5 },
      meals: multiDayPlan.meals.map((m) => ({ ...m, time: m.time.slice(0, 16) })),
      medicines: [
        {
          time: '2026-10-16T08:00',
          name: 'glimepiride',
          display_name: 'Glimepiride',
          display_name_hi: 'ग्लिमेपिराइड',
          dose: 2,
          unit: 'mg',
          usual_dose: 2,
          changed: false,
        },
        {
          time: '2026-10-15T08:00',
          name: 'glimepiride',
          display_name: 'Glimepiride',
          display_name_hi: 'ग्लिमेपिराइड',
          dose: 2,
          unit: 'mg',
          usual_dose: 2,
          changed: false,
        },
      ],
      activities: [],
    },
  }
  mockApi({
    'GET /api/patients/SY-0001/plans/default': () => multiDayPlan,
    'POST /api/patients/SY-0001/compare': () => ({
      plan_a: multiSim,
      plan_b: { ...multiSim, plan: { ...multiDayPlan, plan_name: 'Plan B: changed plan' } },
    }),
  })
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  const planSection = screen.getByRole('heading', { name: 'Plan A: usual medicines' }).closest('section')!
  expect(within(planSection).getByText('Day before the fast, 7:30 pm')).toBeInTheDocument()
  expect(within(planSection).getByText('Day of the fast, 7:30 pm')).toBeInTheDocument()
  expect(within(planSection).getByText('Day of the fast, 8:00 am')).toBeInTheDocument()
  expect(within(planSection).getByText('Next day, 8:00 am')).toBeInTheDocument()

  const dayBeforeItem = within(planSection).getByText('Day before the fast, 7:30 pm').closest('li')!
  const dayOfItem = within(planSection).getByText('Day of the fast, 7:30 pm').closest('li')!
  expect(dayBeforeItem.compareDocumentPosition(dayOfItem) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('shares fast type and date above tabs and confirms before rebuilding both plans', async () => {
  const rebuilt = {
    ...fixtures.plan,
    template_id: 'navratri_one_meal',
    fast_type: 'navratri',
    date: '2026-10-30',
  }
  const fetchMock = mockApi({
    'POST /api/patients/SY-0001/plans/from-template': () => rebuilt,
  })
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  expect(screen.getAllByLabelText('Date of the fast')).toHaveLength(1)
  const dateInput = screen.getByLabelText('Date of the fast')
  fireEvent.change(dateInput, { target: { value: '2026-10-30' } })

  const dialog = await screen.findByRole('dialog')
  expect(
    within(dialog).getByText(/meals, medicines and activities will be replaced/i),
  ).toBeInTheDocument()

  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(screen.getByLabelText('Date of the fast')).toHaveValue('2026-10-28')

  fireEvent.change(dateInput, { target: { value: '2026-10-30' } })
  const confirmDialog = await screen.findByRole('dialog')
  await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Replace both plans' }))

  await waitFor(() => expect(screen.getByLabelText('Date of the fast')).toHaveValue('2026-10-30'))
  const templateCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('/from-template'))
  expect(templateCalls).toHaveLength(1)
})

test('shows an error when saving tested plans fails and keeps them unsaved', async () => {
  mockApi({
    'GET /api/patients/SY-0001/plans': () => ({
      status: 'draft',
      plans: { 'plan-a': fixtures.plan, 'plan-b': fixtures.plan_b },
    }),
    'PUT /api/patients/SY-0001/plans/plan-b': () => ({
      status: 500,
      body: { detail: 'Could not save.' },
    }),
  })
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  await userEvent.click(screen.getByRole('button', { name: 'Test and compare both plans' }))
  expect(
    await screen.findByText('The plans were compared, but they could not be saved. Please try again.'),
  ).toBeInTheDocument()
})

test('warns when Plan B is identical to Plan A and hides Plan B approval', async () => {
  mockApi()
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  expect(
    screen.getByText(
      'Plan B is still the same as Plan A. Please change Plan B to compare a different plan.',
    ),
  ).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Approve this plan \(Plan B/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Approve this plan \(Plan A/ })).toBeInTheDocument()
})

test('shows an amber alert above the comparison table and in approval when a sulfonylurea dose or time changes', async () => {
  const modifiedB = {
    ...fixtures.plan_b,
    medicines: fixtures.plan_b.medicines.map((m) =>
      m.name === 'glimepiride' ? { ...m, dose: 1 } : m,
    ),
  }
  mockApi({
    'GET /api/patients/SY-0001/plans': () => ({
      status: 'draft',
      plans: { 'plan-a': fixtures.plan, 'plan-b': modifiedB },
    }),
  })
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  const alerts = screen.getAllByText(
    'This plan changes a sulfonylurea dose or time. The virtual patient cannot estimate the effect of that change. Please judge it clinically.',
  )
  expect(alerts.length).toBeGreaterThanOrEqual(2)
})

test('warns beside the event and in results when insulin or a sulfonylurea is scheduled during the fast with no meal in the 2 hours before', async () => {
  mockApi()
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  const warnings = screen.getAllByText(
    'This plan includes Glimepiride at 8:00 am during the fast, with no meal in the 2 hours before. Please review this dose.',
  )
  expect(warnings.length).toBeGreaterThanOrEqual(2)
})

test('approval dialog shows patient details, fast, IDF-DAR risk, low blood sugar chance and active cautions', async () => {
  mockApi({
    'GET /api/patients/SY-0001': () => ({
      patient_id: 'SY-0001',
      name: 'Sunita Sharma',
      name_hi: 'सुनीता शर्मा',
      age: 54,
      language: 'en',
    }),
    'GET /api/patients/SY-0001/plans': () => ({
      status: 'draft',
      plans: { 'plan-a': fixtures.plan, 'plan-b': fixtures.plan_b },
    }),
  })
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  await userEvent.click(screen.getByRole('button', { name: /Approve this plan \(Plan B/ }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText(/Sunita Sharma, Age 54/)).toBeInTheDocument()
  expect(within(dialog).getByText(/Karva Chauth on 28 October 2026/)).toBeInTheDocument()
  expect(within(dialog).getByText(/Low risk, 2\.5 points/)).toBeInTheDocument()
  expect(within(dialog).getByText(/4% \(Low\)/)).toBeInTheDocument()
  expect(within(dialog).getByText(/Dehydration caution/i)).toBeInTheDocument()
})

test('links 12-hour time text via aria-describedby and keeps cleared Hindi meal description empty', async () => {
  mockApi()
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  const fastStartTime = screen.getByLabelText('Start of the fast: time')
  const describedBy = fastStartTime.getAttribute('aria-describedby') ?? ''
  expect(describedBy).not.toBe('')
  expect(document.getElementById(describedBy)).toHaveTextContent('5:00 am')

  await i18n.changeLanguage('hi')
  const mealInput = screen.getByDisplayValue('सूर्योदय से पहले सरगी')
  await userEvent.clear(mealInput)
  expect(mealInput).toHaveValue('')
})

test('moves focus to results heading when simulation finishes and moves focus cleanly when removing an existing medicine', async () => {
  mockApi({
    'GET /api/patients/SY-0001/plans': () => ({
      status: 'draft',
      plans: { 'plan-a': fixtures.plan, 'plan-b': fixtures.plan_b },
    }),
  })
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)

  await userEvent.click(screen.getByRole('button', { name: 'Test and compare both plans' }))
  await waitFor(() =>
    expect(screen.getAllByText('The simulation results are ready.')).toHaveLength(2),
  )
  expect(screen.getByRole('heading', { name: 'Results of the simulation' })).toHaveFocus()

  const removeFirst = screen.getByRole('button', { name: 'Remove medicine 1, Glimepiride' })
  await userEvent.click(removeFirst)
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Remove medicine 1, Metformin' })).toBeInTheDocument(),
  )
  // The next row takes the focus, so that a keyboard user stays in the list of medicines.
  const nextRow = screen
    .getByRole('button', { name: 'Remove medicine 1, Metformin' })
    .closest('details')!
  await waitFor(() => expect(nextRow.querySelector('summary')).toHaveFocus())
  expect(nextRow.querySelector('summary')).toHaveTextContent('Metformin')
})

test('opens a row that has an error, opens an added row, and marks what differs from Plan A', async () => {
  mockApi()
  renderSimulator()
  await screen.findByText(/With Plan A, the predicted lowest glucose is/)
  expect(screen.queryByText('What Plan B changes')).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Open Plan B to change it' }))
  const panel = screen.getByRole('tabpanel', { name: /Plan B/ })
  expect(within(panel).queryByText('Differs from Plan A')).not.toBeInTheDocument()

  const carbohydrate = within(panel).getByLabelText('Carbohydrate, Sargi before sunrise')
  const mealRow = carbohydrate.closest('details')!
  expect(mealRow.open).toBe(false)
  await userEvent.clear(carbohydrate)
  expect(mealRow.open).toBe(true)
  await userEvent.type(carbohydrate, '45')
  expect(within(panel).getAllByText('Differs from Plan A')).toHaveLength(1)

  await userEvent.click(within(panel).getByRole('button', { name: 'Add a medicine' }))
  const added = within(panel).getAllByLabelText('Medicine').at(-1)!
  expect(added.closest('details')!.open).toBe(true)
  expect(added).toHaveFocus()

  await userEvent.click(within(panel).getByRole('button', { name: /Remove medicine 5/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Test and compare both plans' }))
  const changes = await screen.findByRole('table', { name: 'What Plan B changes' })
  const row = within(changes).getByRole('row', { name: /Sargi before sunrise/ })
  expect(row).toHaveTextContent('60 g of carbohydrate, 4:30 am')
  expect(row).toHaveTextContent('45 g of carbohydrate, 4:30 am')
})
