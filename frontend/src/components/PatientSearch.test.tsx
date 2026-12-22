import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { Layout } from '@/components/Layout'
import { PatientsPage } from '@/pages/PatientsPage'
import fixtures from '@/test/fixtures.json'

function renderDashboard(path: string, healthStatus = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const clean = input.split('?')[0]
      if (clean === '/api/health') {
        return new Response(JSON.stringify({ status: 'ok', version: '0.1.0' }), {
          status: healthStatus,
        })
      }
      if (clean === '/api/config') {
        return new Response(JSON.stringify({ mode: 'full', version: '0.1.0' }))
      }
      if (clean === '/api/patients') return new Response(JSON.stringify(fixtures.patients))
      if (clean === '/api/templates') return new Response(JSON.stringify(fixtures.templates))
      return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 })
    }),
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<p>Home content</p>} />
            <Route path="patients" element={<PatientsPage />} />
            <Route path="patients/:id" element={<p>Virtual patient content</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

test('the keyboard opens the patient search, moves through the results and opens a patient', async () => {
  renderDashboard('/')
  await screen.findByText('Home content')

  await userEvent.keyboard('{Control>}k{/Control}')
  const dialog = await screen.findByRole('dialog')
  const field = within(dialog).getByRole('combobox')
  expect(field).toHaveFocus()
  expect(await within(dialog).findAllByRole('option')).toHaveLength(fixtures.patients.length)

  await userEvent.type(field, 'sunita')
  expect(within(dialog).getAllByRole('option')).toHaveLength(1)
  expect(within(dialog).getByRole('option')).toHaveTextContent('Sunita Sharma, Age 54')

  await userEvent.keyboard('{Enter}')
  expect(await screen.findByText('Virtual patient content')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('the doctor can search, filter and sort the list of patients', async () => {
  renderDashboard('/patients')
  await screen.findByText('Ramesh Patel, Age 62')
  expect(document.title).toBe('Patients who plan to fast | Rozmarra')
  const names = () =>
    screen.getAllByRole('link', { name: /, Age \d+$/ }).map((link) => link.textContent)
  expect(names()[0]).toBe('Ramesh Patel, Age 62')

  await userEvent.click(screen.getByRole('button', { name: /^Patient$/ }))
  expect(names()).toEqual([...names()].sort())
  expect(names()[0]).toBe('Abdul Rahman, Age 58')

  await userEvent.click(screen.getByRole('button', { name: /^Approved/ }))
  expect(names()).toEqual(['Sunita Sharma, Age 54'])

  await userEvent.type(
    screen.getByLabelText('Search by name, patient number or fast'),
    'no such patient',
  )
  expect(screen.getByText('No patient matches this search.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Show all patients' }))
  expect(names()).toHaveLength(fixtures.patients.length)
})
