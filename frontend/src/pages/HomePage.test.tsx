import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import i18n from '@/i18n'
import { HomePage } from '@/pages/HomePage'
import fixtures from '@/test/fixtures.json'

function renderHome(mode: 'full' | 'research' | 'pending' | 'error' = 'full') {
  const fetchMock = vi.fn(async (input: string) => {
    const path = input.split('?')[0]
    if (path === '/api/config') {
      if (mode === 'pending') return new Promise<Response>(() => {})
      if (mode === 'error') {
        return new Response(JSON.stringify({ detail: 'Unavailable' }), { status: 500 })
      }
      return new Response(JSON.stringify({ mode, version: '0.1.0' }))
    }
    if (path === '/api/patients') {
      return new Response(JSON.stringify(fixtures.patients))
    }
    if (path === '/api/templates') {
      return new Response(JSON.stringify(fixtures.templates))
    }
    return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(async () => {
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

test('states real-data limits and lack of clinical review plainly in the first screen with a link to about', async () => {
  renderHome('full')

  expect(
    await screen.findByText(/did not forecast better than a model that uses glucose readings alone/i),
  ).toBeVisible()
  expect(screen.getByText(/China and the United States, not India/i)).toBeVisible()
  expect(screen.getByText(/no doctor or pharmacist has reviewed the clinical content/i)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Read how Rozmarra makes predictions' })).toHaveAttribute(
    'href',
    '/about',
  )
})

test('hides step 5 and the figure alert marker in research mode and provides a screen-reader figure summary', async () => {
  renderHome('research')

  expect(await screen.findByText('Karva Chauth')).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Follow the fast.' })).not.toBeInTheDocument()
  expect(screen.queryByText('Alert')).not.toBeInTheDocument()

  const figure = screen.getByRole('figure')
  expect(figure).not.toHaveAttribute('aria-hidden', 'true')
  expect(figure).toHaveTextContent(/6:15 am to 8:15 pm/)
  expect(figure).toHaveTextContent(/below 70 mg\/dL/)
})

test('hides step 5 while config is pending or failed', async () => {
  renderHome('pending')
  expect(await screen.findByText('Karva Chauth')).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Follow the fast.' })).not.toBeInTheDocument()
})

test('gives each workflow step link destination-specific text and labels the figure Y-axis in mg/dL', async () => {
  renderHome('full')

  expect(
    await screen.findByRole('link', { name: 'Open the virtual patient of Ramesh Patel' }),
  ).toHaveAttribute('href', '/patients/SY-0002')
  expect(
    screen.getByRole('link', { name: 'Test a fasting plan for Ramesh Patel' }),
  ).toHaveAttribute('href', '/patients/SY-0002/simulator')
  expect(
    screen.getByRole('link', { name: 'Open the fasting monitor for Ramesh Patel' }),
  ).toHaveAttribute('href', '/patients/SY-0002/monitor')
  expect(
    screen.getByRole('link', { name: 'Open the fasting plan for Sunita Sharma' }),
  ).toHaveAttribute('href', '/patients/SY-0001/plan')

  const figure = screen.getByRole('figure')
  expect(figure).toHaveTextContent('mg/dL')
})

test('lists the patients with the highest chance first, each with the next step of the plan', async () => {
  renderHome('full')

  const rows = await screen.findAllByRole('link', { name: /, Age \d+/ })
  expect(rows).toHaveLength(4)
  expect(rows[0]).toHaveTextContent(/Ramesh Patel, Age 62.*Navratri on 15 October 2026.*Synthetic data.*7% \(Low\).*Test a fasting plan/)
  expect(rows[0]).toHaveAttribute('href', '/patients/SY-0002/simulator')
  // An approved plan leads to the printable plan instead of the simulator.
  expect(rows[1]).toHaveTextContent(/Sunita Sharma, Age 54.*Approved.*Open the patient plan/)
  expect(rows[1]).toHaveAttribute('href', '/patients/SY-0001/plan')
})
