import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { GuardedNavLink } from '@/lib/unsavedChanges'

function renderTabs() {
  return render(
    <MemoryRouter initialEntries={['/first']}>
      <GuardedNavLink to="/second" viewTransition>
        Second screen
      </GuardedNavLink>
      <Routes>
        <Route path="first" element={<p>First content</p>} />
        <Route path="second" element={<p>Second content</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  Reflect.deleteProperty(document, 'startViewTransition')
})

test('a link with a view transition changes the screen inside the browser view transition', async () => {
  const startViewTransition = vi.fn((update: () => void) => {
    update()
    return { finished: Promise.resolve() }
  })
  Object.defineProperty(document, 'startViewTransition', {
    value: startViewTransition,
    configurable: true,
  })
  renderTabs()

  fireEvent.click(screen.getByRole('link', { name: 'Second screen' }))

  expect(startViewTransition).toHaveBeenCalledTimes(1)
  expect(await screen.findByText('Second content')).toBeInTheDocument()
})

test('a link with a view transition still changes the screen in browsers without view transitions', async () => {
  renderTabs()

  fireEvent.click(screen.getByRole('link', { name: 'Second screen' }))

  expect(await screen.findByText('Second content')).toBeInTheDocument()
})

test('a link with a view transition leaves a click with a modifier key to the browser', () => {
  const startViewTransition = vi.fn()
  Object.defineProperty(document, 'startViewTransition', {
    value: startViewTransition,
    configurable: true,
  })
  renderTabs()

  fireEvent.click(screen.getByRole('link', { name: 'Second screen' }), { ctrlKey: true })

  expect(startViewTransition).not.toHaveBeenCalled()
})
