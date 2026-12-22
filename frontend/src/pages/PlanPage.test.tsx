import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import i18n from '@/i18n'
import { Toaster } from '@/components/Toaster'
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
        <Toaster />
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

test('shows the plan as an A4 print preview', async () => {
  mockPlanApi()
  renderPlanPage()

  await screen.findByTitle('Patient fasting plan in English')
  expect(screen.getByText('This is a preview of the plan on A4 paper.')).toBeInTheDocument()
})

test('the plan frame grows with the plan so that nothing is cut off', async () => {
  let resized: (() => void) | undefined
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  mockPlanApi()
  renderPlanPage()

  const iframe = (await screen.findByTitle('Patient fasting plan in English')) as HTMLIFrameElement
  const frameDocument = iframe.contentDocument!
  frameDocument.open()
  frameDocument.write('<body><p>Plan</p></body>')
  frameDocument.close()
  const body = frameDocument.body
  Object.defineProperty(body, 'scrollHeight', { value: 900, configurable: true })
  fireEvent.load(iframe)
  expect(iframe.style.height).toBe('932px')

  // Late fonts or a narrower screen make the plan taller after it has loaded.
  Object.defineProperty(body, 'scrollHeight', { value: 1400, configurable: true })
  act(() => resized?.())
  expect(iframe.style.height).toBe('1432px')
})

test('the doctor can copy the short message, and a message confirms it', async () => {
  mockPlanApi()
  const user = userEvent.setup()
  renderPlanPage()

  await user.click(await screen.findByRole('button', { name: 'Copy the message' }))
  expect(await navigator.clipboard.readText()).toBe('Short SMS text')
  expect(await screen.findByText('The message was copied.')).toBeInTheDocument()
})
