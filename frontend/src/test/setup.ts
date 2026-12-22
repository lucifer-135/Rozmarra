import '@testing-library/jest-dom/vitest'
import '@/i18n'

// The test browser (jsdom) has no ResizeObserver, pointer-capture or scrollIntoView, which Radix uses.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver

// jsdom prints a warning instead of scrolling, and the layout scrolls to the top of a new screen.
if (typeof window !== 'undefined') window.scrollTo = () => {}

if (typeof Element !== 'undefined') {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
}
