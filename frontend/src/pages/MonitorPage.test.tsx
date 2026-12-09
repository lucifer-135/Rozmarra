import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import i18n from '@/i18n'
import { MonitorPage } from '@/pages/MonitorPage'
import fixtures from '@/test/fixtures.json'

vi.mock('echarts-for-react/esm/core', () => ({ default: () => <div data-testid="chart" /> }))

function renderMonitor({
  patientId = 'SY-0001',
  configMode = 'full',
  patientsStatus = 200,
}: {
  patientId?: string
  configMode?: 'full' | 'research' | 'pending' | 'error'
  patientsStatus?: number
} = {}) {
  const fetchMock = vi.fn(async (input: string) => {
    const [path, query = ''] = input.split('?')
    if (path === '/api/config') {
      if (configMode === 'pending') return new Promise<Response>(() => {})
      if (configMode === 'error') {
        return new Response(JSON.stringify({ detail: 'Unavailable' }), { status: 500 })
      }
      return new Response(JSON.stringify({ mode: configMode, version: '0.1.0' }))
    }
    if (path === '/api/patients') {
      if (patientsStatus !== 200) {
        return new Response(JSON.stringify({ detail: 'Server error' }), { status: patientsStatus })
      }
      return new Response(JSON.stringify(fixtures.patients))
    }
    if (path === `/api/patients/${patientId}/replay` && query.includes('at=')) {
      return new Response(
        JSON.stringify({
          patient_id: patientId,
          source: 'synthetic',
          time: '2026-10-28T08:00:00',
          time_text: '8:00 am',
          enough_data: true,
          glucose: { times: ['2026-10-28T08:00:00'], values: [110] },
          heart_rate: { times: ['2026-10-28T08:00:00'], values: [72] },
          hrv_rmssd: { times: ['2026-10-28T08:00:00'], values: [30] },
          steps: { times: ['2026-10-28T08:00:00'], values: [10] },
          alerts_so_far: [],
          chance_of_low_next_60_min: { value: 0.05, percent: 5, word: 'Low' },
          alert: false,
          above_alert_threshold: false,
          predicted_lowest_mg_dl: 95,
          predicted_lowest_time: '2026-10-28T09:00:00',
          reasons: [],
        }),
      )
    }
    if (path === `/api/patients/${patientId}/replay`) {
      return new Response(
        JSON.stringify({
          fast_start: '2026-10-28T05:00:00',
          fast_end: '2026-10-28T20:14:00',
          times: ['2026-10-28T08:00:00'],
          chances: [0.05],
          enough_data: [true],
          alert_threshold: 0.089,
          alerts: [],
        }),
      )
    }
    return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return {
    fetchMock,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/patients/${patientId}/monitor`]}>
          <Routes>
            <Route path="/patients/:id/monitor" element={<MonitorPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  }
}

afterEach(async () => {
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

test('shows an error state when the patient request fails instead of loading forever', async () => {
  const { fetchMock } = renderMonitor({ configMode: 'full', patientsStatus: 500 })

  expect(await screen.findByText('The data could not be loaded.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/replay'))).toBe(false)
})

test('treats pending or failed config as research mode on the monitor page', async () => {
  const { fetchMock } = renderMonitor({ configMode: 'pending' })

  expect(
    await screen.findByText('The live fasting monitor is not included in the research release.'),
  ).toBeInTheDocument()
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/replay'))).toBe(false)
})

test('states the measured false alert rate and median warning time from the synthetic test', async () => {
  renderMonitor({ configMode: 'full', patientsStatus: 200 })

  expect(
    await screen.findByText(/1\.9 false alerts per patient per fasting day.*25 minutes/i),
  ).toBeInTheDocument()
})

test('shows Not available instead of 0 mg/dL when predicted lowest glucose is missing', async () => {
  const fetchMock = vi.fn(async (input: string) => {
    const [path, query = ''] = input.split('?')
    if (path === '/api/config') {
      return new Response(JSON.stringify({ mode: 'full', version: '0.1.0' }))
    }
    if (path === '/api/patients') {
      return new Response(JSON.stringify(fixtures.patients))
    }
    if (path === '/api/patients/SY-0001/replay' && query.includes('at=')) {
      return new Response(
        JSON.stringify({
          patient_id: 'SY-0001',
          source: 'synthetic',
          time: '2026-10-28T08:00:00',
          time_text: '8:00 am',
          enough_data: true,
          glucose: { times: ['2026-10-28T08:00:00'], values: [110] },
          heart_rate: { times: ['2026-10-28T08:00:00'], values: [72] },
          hrv_rmssd: { times: ['2026-10-28T08:00:00'], values: [30] },
          steps: { times: ['2026-10-28T08:00:00'], values: [10] },
          alerts_so_far: [],
          chance_of_low_next_60_min: { value: 0.05, percent: 5, word: 'Low' },
          alert: false,
          above_alert_threshold: false,
          reasons: [],
        }),
      )
    }
    if (path === '/api/patients/SY-0001/replay') {
      return new Response(
        JSON.stringify({
          fast_start: '2026-10-28T05:00:00',
          fast_end: '2026-10-28T20:14:00',
          times: ['2026-10-28T08:00:00'],
          chances: [0.05],
          enough_data: [true],
          alert_threshold: 0.089,
          alerts: [],
        }),
      )
    }
    return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/patients/SY-0001/monitor']}>
        <Routes>
          <Route path="/patients/:id/monitor" element={<MonitorPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

  expect(
    await screen.findByText('Predicted lowest value in the next 2 hours: Not available.'),
  ).toBeInTheDocument()
  expect(screen.queryByText(/\b0 mg\/dL/)).not.toBeInTheDocument()
})
