import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en.json'
import hi from './hi.json'

// All interface text lives in en.json and hi.json. Components must not contain
// hard-coded text. A native Hindi speaker reviews hi.json before the submission.
export const LANGUAGES = ['en', 'hi'] as const
export type Language = (typeof LANGUAGES)[number]

const STORAGE_KEY = 'rozmarra-language'

/** The language that the doctor chose last time on this computer, or English. */
function savedLanguage(): Language {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    return LANGUAGES.find((language) => language === saved) ?? 'en'
  } catch {
    // A browser that blocks storage starts in English on every visit.
    return 'en'
  }
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    hi: { translation: hi },
  },
  lng: savedLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
})

document.documentElement.lang = i18n.language

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language
  try {
    window.localStorage.setItem(STORAGE_KEY, language)
  } catch {
    // The choice still applies to this visit when the browser blocks storage.
  }
})

export default i18n
