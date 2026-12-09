import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import i18n from '@/i18n'
import { PlanPage } from '@/pages/PlanPage'
import fixtures from '@/test/fixtures.json'

function mockPlanApi({
  patientLanguage = 'en',
  patientStatus = 200,
  documentStatus = 200,
}: {
  patientLanguage?: string
  patientStatus?: number
  documentStatus?: number
} = {}) {
  const approvedPlan = {
    ...fixtures.plan,
    status: 'approved',
    approved_by: 'Meera Iyer',
    approved_on: '2026-10-13',
  }
  const fetchMock = vi.fn(async (input: string) => {
    const path = input.split('?')[0]
    if (path === '/api/config') {
      return new Response(JSON.stringify({ mode: 'full', version: '0.1.0' }))
    }
    if (path === '/api/patients/SY-0001/plans') {
      return new Response(
        JSON.stringify({ status: 'approved', plans: { 'plan-a': approvedPlan } }),
      )
    }
    if (path === '/api/patients/SY-0001') {
      if (patientStatus !== 200) {
        return new Response(JSON.stringify({ detail: 'Not found.' }), { status: patientStatus })
      }
      return new Response(JSON.stringify({ patient_id: 'SY-0001', language: patientLanguage }))
    }
    if (path.endsWith('/document')) {
      if (documentStatus !== 200) {
        return new Response(JSON.stringify({ detail: 'Server error' }), { status: documentStatus })
      }
      return new Response('Short SMS text')
    }
    return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderPlanPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/patients/SY-0001/plan']}>
        <Routes>
          <Route path="/patients/:id/plan" element={<PlanPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

test('opens the printable plan in the preferred language of the patient', async () => {
  mockPlanApi({ patientLanguage: 'hi' })
  renderPlanPage()

  const iframe = await screen.findByTitle('Patient fasting plan in हिन्दी')
  expect(iframe).toHaveAttribute('src', '/api/patients/SY-0001/plans/plan-a/document?lang=hi')
})

test('falls back to the active dashboard language when the patient has no preferred language', async () => {
  await i18n.changeLanguage('hi')
  mockPlanApi({ patientLanguage: '' })
  renderPlanPage()

  const iframe = await screen.findByTitle('हिन्दी में मरीज़ की उपवास योजना')
  expect(iframe).toHaveAttribute('src', '/api/patients/SY-0001/plans/plan-a/document?lang=hi')
})

test('keeps the frame visible with a loading message while changing language', async () => {
  mockPlanApi({ patientLanguage: 'en' })
  renderPlanPage()

  const iframe = await screen.findByTitle('Patient fasting plan in English')
  fireEvent.load(iframe)

  await userEvent.click(screen.getByRole('button', { name: 'हिन्दी' }))
  const updatedFrame = screen.getByTitle('Patient fasting plan in हिन्दी')
  expect(updatedFrame).not.toHaveClass('opacity-0')
  expect(
    screen.getByText('The dashboard is loading the patient plan in हिन्दी.'),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeDisabled()

  fireEvent.load(updatedFrame)
  expect(
    screen.queryByText('The dashboard is loading the patient plan in हिन्दी.'),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Print or save as PDF' })).toBeEnabled()
})

test('shows an error message with retry when the document fails to load', async () => {
  const fetchMock = mockPlanApi({ patientLanguage: 'en', documentStatus: 500 })
  renderPlanPage()

  expect(
    await screen.findByText('The patient plan could not be loaded. Please try again.'),
  ).toBeInTheDocument()
  const retry = screen.getByRole('button', { name: 'Try again' })
  expect(retry).toBeInTheDocument()

  fetchMock.mockImplementation(async (input: string) => {
    const path = input.split('?')[0]
    if (path === '/api/config') return new Response(JSON.stringify({ mode: 'full', version: '0.1.0' }))
    if (path.endsWith('/document')) return new Response('Short SMS text')
    return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
  })
  await userEvent.click(retry)
  expect(screen.getByTitle('Patient fasting plan in English')).toBeInTheDocument()
})

test('shows an error message with retry if the document does not finish loading within 15 seconds', async () => {
  vi.useFakeTimers()
  mockPlanApi({ patientLanguage: 'en' })
  renderPlanPage()

  await act(async () => {
    await vi.advanceTimersByTimeAsync(100)
  })
  expect(screen.getByTitle('Patient fasting plan in English')).toBeInTheDocument()

  await act(async () => {
    await vi.advanceTimersByTimeAsync(15_000)
  })
  expect(
    screen.getByText('The patient plan could not be loaded. Please try again.'),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
})
