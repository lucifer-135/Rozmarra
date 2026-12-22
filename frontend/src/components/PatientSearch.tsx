import { useQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { type KeyboardEvent, useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { fetchPatients } from '@/api/client'
import type { PatientRow } from '@/api/types'
import { Avatar } from '@/components/Avatar'
import { PlanStatusBadge } from '@/components/badges'
import { QueryState } from '@/components/QueryState'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatDate } from '@/lib/format'
import { useFastName, usePatientName } from '@/lib/hooks'
import { filterPatients } from '@/lib/patientList'
import { useGuardedNavigate } from '@/lib/unsavedChanges'
import { cn } from '@/lib/utils'

function SearchResults({ rows, onChoose }: { rows: PatientRow[]; onChoose: (id: string) => void }) {
  const { t, i18n } = useTranslation()
  const fastName = useFastName()
  const patientName = usePatientName()
  const listId = useId()
  const [text, setText] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const nameOfFast = (row: PatientRow) => fastName(row.template_id, row.fast)
  const matches = filterPatients(rows, { text, fastName: nameOfFast })
  const active = matches[Math.min(activeIndex, matches.length - 1)]

  function onKeyDown(event: KeyboardEvent) {
    if (matches.length === 0) return
    if (event.key === 'ArrowDown') setActiveIndex((activeIndex + 1) % matches.length)
    else if (event.key === 'ArrowUp') {
      setActiveIndex((activeIndex - 1 + matches.length) % matches.length)
    } else if (event.key === 'Enter') onChoose(active.patient_id)
    else return
    event.preventDefault()
  }

  return (
    <div className="grid gap-3">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="text"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={active && `${listId}-${active.patient_id}`}
          aria-autocomplete="list"
          aria-label={t('search.title')}
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder={t('search.placeholder')}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setActiveIndex(0)
          }}
          onKeyDown={onKeyDown}
          className="h-12 w-full rounded-[10px] border border-input bg-card pr-3 pl-11 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring"
        />
      </div>
      <ul
        id={listId}
        role="listbox"
        aria-label={t('search.title')}
        className="-mx-2 grid max-h-[50vh] content-start overflow-y-auto"
      >
        {matches.map((row) => (
          <li
            key={row.patient_id}
            id={`${listId}-${row.patient_id}`}
            role="option"
            aria-selected={row === active}
            // The pointer and the arrow keys move the same highlight.
            onPointerMove={() => setActiveIndex(matches.indexOf(row))}
            onClick={() => onChoose(row.patient_id)}
            className={cn(
              'flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5',
              row === active && 'bg-primary-soft',
            )}
          >
            <Avatar name={patientName(row)} className={cn(row === active && 'bg-card')} />
            <span className="grid min-w-0 flex-1">
              <span className="font-semibold">
                {t('patient.nameAndAge', { name: patientName(row), age: row.age })}
              </span>
              <span className="text-muted-foreground">
                {t('patient.fastOn', {
                  fast: nameOfFast(row),
                  date: formatDate(row.fast_date, i18n.language),
                })}
              </span>
            </span>
            <span className="max-sm:hidden">
              <PlanStatusBadge status={row.plan_status} />
            </span>
          </li>
        ))}
      </ul>
      {matches.length === 0 && (
        <p role="status" className="pb-2 text-muted-foreground">
          {t('search.empty', { text: text.trim() })}
        </p>
      )}
    </div>
  )
}

/** Finds a patient from any screen. The keyboard shortcut is Ctrl+K, or Command+K on a Mac. */
export function PatientSearch() {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const guardedNavigate = useGuardedNavigate()
  const patients = useQuery({ queryKey: ['patients'], queryFn: fetchPatients, enabled: isOpen })

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey)) return
      // Another dialog, such as the approval, keeps the doctor's attention until it is closed.
      if (document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      setIsOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={t('search.open')}
        onClick={() => setIsOpen(true)}
        className="flex h-11 items-center gap-2 rounded-[10px] border border-white/25 bg-white/10 px-3 text-base text-on-frame transition-colors outline-none hover:border-white/45 hover:bg-white/15 hover:text-white focus-visible:ring-3 focus-visible:ring-primary-on-tile xl:w-60"
      >
        <Search aria-hidden className="size-5 shrink-0" />
        <span className="max-xl:hidden">{t('search.open')}</span>
        <kbd className="ml-auto font-sans text-on-frame-muted max-xl:hidden">
          {t('search.shortcut')}
        </kbd>
      </button>
      <DialogContent
        showCloseButton={false}
        className="top-[8vh] translate-y-0 gap-4 text-base sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle className="pr-10">{t('search.title')}</DialogTitle>
          <DialogDescription className="max-md:sr-only">{t('search.description')}</DialogDescription>
        </DialogHeader>
        <QueryState query={patients}>
          {(rows) => (
            <SearchResults
              rows={rows}
              onChoose={(id) => {
                setIsOpen(false)
                guardedNavigate(`/patients/${id}`, { viewTransition: true })
              }}
            />
          )}
        </QueryState>
        <DialogClose asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('common.close')}
            className="absolute top-3.5 right-3.5"
          >
            <X aria-hidden />
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}
