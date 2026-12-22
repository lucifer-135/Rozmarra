import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { Layout } from '@/components/Layout'
import { Lede, LearnMore } from '@/components/LearnMore'
import { PatientLayout } from '@/components/PatientLayout'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useUnsavedChangesGuard } from '@/lib/unsavedChanges'
import i18n from '@/i18n'
import fixtures from '@/test/fixtures.json'

function renderWithLayout(
  path: string,
  routes: Record<string, () => Response | Promise<Response>>,
) {
  const fetchMock = vi.fn(async (input: string) => {
    const clean = input.split('?')[0]
    const handler = routes[clean]
    if (!handler) return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
    return handler()
  })
  vi.stubGlobal('fetch', fetchMock)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<p>Home content</p>} />
            <Route path="patients" element={<p>Patients content</p>} />
            <Route path="about" element={<p>About content</p>} />
            <Route path="patients/:id" element={<PatientLayout />}>
              <Route index element={<p>Virtual patient content</p>} />
              <Route path="simulator" element={<p>Simulator content</p>} />
              <Route path="monitor" element={<p>Monitor content</p>} />
              <Route path="plan" element={<p>Plan content</p>} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(async () => {
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

test('shows no release banner in either mode, because the footer and the screens already say what is included', async () => {
  renderWithLayout('/', {
    '/api/health': () => new Response(JSON.stringify({ status: 'ok', version: '0.1.0' })),
    '/api/config': () => new Response(JSON.stringify({ mode: 'full', version: '0.1.0' })),
  })
  expect(await screen.findByText('The Rozmarra service is running. The service version is 0.1.0.')).toBeInTheDocument()
  expect(screen.queryByText(/This is the full demonstration build/)).not.toBeInTheDocument()

  cleanup()
  renderWithLayout('/', {
    '/api/health': () => new Response(JSON.stringify({ status: 'ok', version: '0.1.0' })),
    '/api/config': () => new Response(JSON.stringify({ mode: 'research', version: '0.1.0' })),
  })
  expect(await screen.findByText('The Rozmarra service is running. The service version is 0.1.0.')).toBeInTheDocument()
  expect(screen.queryByText(/This is the research release/)).not.toBeInTheDocument()
})

test('treats loading config as research mode so hidden features never flash', async () => {
  renderWithLayout('/patients/SY-0001', {
    '/api/health': () => new Response(JSON.stringify({ status: 'ok', version: '0.1.0' })),
    '/api/config': () => new Promise(() => {}),
    '/api/patients': () => new Response(JSON.stringify(fixtures.patients)),
  })

  expect(await screen.findByText('Sunita Sharma, Age 54')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Live fasting monitor' })).not.toBeInTheDocument()
})

test('treats failed config as research mode so hidden features stay hidden', async () => {
  renderWithLayout('/patients/SY-0001', {
    '/api/health': () => new Response(JSON.stringify({ status: 'ok', version: '0.1.0' })),
    '/api/config': () => new Response(JSON.stringify({ detail: 'Unavailable' }), { status: 500 }),
    '/api/patients': () => new Response(JSON.stringify(fixtures.patients)),
  })

  expect(await screen.findByText('Sunita Sharma, Age 54')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Live fasting monitor' })).not.toBeInTheDocument()
})

test('keeps every top navigation link visible by wrapping instead of horizontal overflow', async () => {
  renderWithLayout('/', {
    '/api/health': () => new Response(JSON.stringify({ status: 'ok', version: '0.1.0' })),
    '/api/config': () => new Response(JSON.stringify({ mode: 'full', version: '0.1.0' })),
  })

  const nav = await screen.findByRole('navigation', { name: 'Main navigation' })
  expect(nav).toHaveClass('flex-wrap')
  expect(nav).not.toHaveClass('overflow-x-auto')
  expect(within(nav).getByRole('link', { name: 'Home' })).toBeVisible()
  expect(within(nav).getByRole('link', { name: 'Patients who plan to fast' })).toBeVisible()
  expect(within(nav).getByRole('link', { name: 'How Rozmarra makes predictions' })).toBeVisible()
})

test('only the active patient tab carries the pill that slides between tabs', async () => {
  renderWithLayout('/patients/SY-0001', {
    '/api/health': () => new Response(JSON.stringify({ status: 'ok', version: '0.1.0' })),
    '/api/config': () => new Response(JSON.stringify({ mode: 'full', version: '0.1.0' })),
    '/api/patients': () => new Response(JSON.stringify(fixtures.patients)),
  })

  const nav = await screen.findByRole('navigation', { name: 'Screens for this patient' })
  const activeTab = within(nav).getByRole('link', { name: 'Virtual patient' })
  expect(activeTab).toHaveAttribute('aria-current', 'page')
  expect(activeTab.querySelector('.patient-tab-pill')).not.toBeNull()
  expect(nav.querySelectorAll('.patient-tab-pill')).toHaveLength(1)
})

test('does not use a full capsule on wrapped patient tabs and raises inactive tab contrast', async () => {
  renderWithLayout('/patients/SY-0001', {
    '/api/health': () => new Response(JSON.stringify({ status: 'ok', version: '0.1.0' })),
    '/api/config': () => new Response(JSON.stringify({ mode: 'full', version: '0.1.0' })),
    '/api/patients': () => new Response(JSON.stringify(fixtures.patients)),
  })

  const nav = await screen.findByRole('navigation', { name: 'Screens for this patient' })
  expect(nav).toHaveClass('rounded-2xl')
  expect(nav).not.toHaveClass('rounded-full')
  const inactiveTab = within(nav).getByRole('link', { name: 'Test a fasting plan' })
  expect(inactiveTab).not.toHaveClass('text-muted-foreground')

  render(
    <Tabs defaultValue="a">
      <TabsList>
        <TabsTrigger value="a">Plan A</TabsTrigger>
        <TabsTrigger value="b">Plan B</TabsTrigger>
      </TabsList>
    </Tabs>,
  )
  const triggerB = screen.getByRole('tab', { name: 'Plan B' })
  expect(triggerB).not.toHaveClass('text-foreground/60')
})

test('gives Learn more summary a 24 px minimum target and keeps safety or limits visible in Lede', () => {
  render(
    <>
      <Lede text="The predicted chance comes from a simulation. It is an estimate from a research prototype, not a diagnosis." />
      <LearnMore>
        <p>Extra details</p>
      </LearnMore>
    </>,
  )

  expect(
    screen.getByText(/It is an estimate from a research prototype, not a diagnosis\./),
  ).toBeVisible()
  const summary = screen.getByText('Learn more').closest('summary')!
  expect(summary).toHaveClass('min-h-6')
})

function DirtySimulatorStub() {
  useUnsavedChangesGuard(true)
  return <p>Dirty simulator content</p>
}

test('header is sticky only from md up so it does not cover tabs on phones', async () => {
  renderWithLayout('/', {
    '/api/health': () => new Response(JSON.stringify({ status: 'ok', version: '0.1.0' })),
    '/api/config': () => new Response(JSON.stringify({ mode: 'full', version: '0.1.0' })),
  })

  const header = (await screen.findByRole('banner'))
  expect(header).toHaveClass('md:sticky', 'md:top-0')
  expect(header).not.toHaveClass('sticky', 'top-0')
})

test('guarded links in Layout and PatientLayout confirm before leaving when unsaved changes exist', async () => {
  const { default: userEvent } = await import('@testing-library/user-event')
  const confirmSpy = vi.spyOn(window, 'confirm')
  const fetchMock = vi.fn(async (input: string) => {
    const clean = input.split('?')[0]
    if (clean === '/api/health') return new Response(JSON.stringify({ status: 'ok', version: '0.1.0' }))
    if (clean === '/api/config') return new Response(JSON.stringify({ mode: 'full', version: '0.1.0' }))
    if (clean === '/api/patients') return new Response(JSON.stringify(fixtures.patients))
    return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/patients/SY-0001/simulator']}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="patients" element={<p>Patients list page</p>} />
            <Route path="patients/:id" element={<PatientLayout />}>
              <Route index element={<p>Virtual patient content</p>} />
              <Route path="simulator" element={<DirtySimulatorStub />} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

  expect(await screen.findByText('Dirty simulator content')).toBeInTheDocument()

  confirmSpy.mockReturnValueOnce(false)
  await userEvent.click(screen.getByRole('link', { name: 'Virtual patient' }))
  expect(confirmSpy).toHaveBeenCalledWith(
    'You have unsaved changes. Do you want to leave this page and lose them?',
  )
  expect(screen.getByText('Dirty simulator content')).toBeInTheDocument()

  confirmSpy.mockReturnValueOnce(true)
  await userEvent.click(screen.getByRole('link', { name: 'Back to the list of patients' }))
  expect(confirmSpy).toHaveBeenCalledTimes(2)
  expect(await screen.findByText('Patients list page')).toBeInTheDocument()
  confirmSpy.mockRestore()
})
