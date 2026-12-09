import { CircleCheck, LoaderCircle } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { stripDoctorTitle } from '@/lib/format'

// The doctor approves a plan before Rozmarra can print it (FR-D5). The approval records the
// doctor's name and the date.

interface Props {
  planName: string
  patientSummary?: string
  fastSummary?: string
  idfDarSummary?: string
  chanceOfLowSummary?: string
  cautions?: string[]
  disabled?: boolean
  busy?: boolean
  error?: string | null
  onApprove: (doctorName: string, contact: string) => Promise<unknown>
}

export function ApproveDialog({
  planName,
  patientSummary,
  fastSummary,
  idfDarSummary,
  chanceOfLowSummary,
  cautions = [],
  disabled,
  busy,
  error,
  onApprove,
}: Props) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [contact, setContact] = useState('')
  const tooShort = stripDoctorTitle(name).length < 3
  const showShortError = name.trim().length > 0 && tooShort
  const doctorHelpId = `${id}-doctor-help`
  const doctorErrorId = `${id}-doctor-error`
  const contactHelpId = `${id}-contact-help`
  const hasSummary = Boolean(patientSummary || fastSummary || idfDarSummary || chanceOfLowSummary || cautions.length > 0)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button disabled={disabled} className="text-base">
          <CircleCheck aria-hidden />
          {t('approve.button')}{' '}
          <span className="sr-only">{t('approve.buttonContext', { plan: planName })}</span>
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="text-base">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (tooShort) return
            void onApprove(name.trim(), contact.trim()).then(() => setOpen(false), () => undefined)
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl">{t('approve.title', { plan: planName })}</DialogTitle>
            <DialogDescription className="text-base">{t('approve.description')}</DialogDescription>
          </DialogHeader>
          {hasSummary && (
            <div className="grid gap-1.5 rounded-lg border bg-parchment p-3 text-base">
              {patientSummary && <p>{t('approve.summaryPatient', { patient: patientSummary })}</p>}
              {fastSummary && <p>{t('approve.summaryFast', { fast: fastSummary })}</p>}
              {idfDarSummary && <p>{t('approve.summaryIdfDar', { risk: idfDarSummary })}</p>}
              {chanceOfLowSummary && (
                <p>{t('approve.summaryChanceLow', { chance: chanceOfLowSummary })}</p>
              )}
              {cautions.length > 0 && (
                <div className="mt-1 rounded-md border border-amber-400 bg-amber-50 p-2.5 text-amber-950">
                  <p className="font-medium">{t('approve.summaryCautions')}</p>
                  <ul className="mt-1 list-disc pl-5">
                    {cautions.map((caution, i) => (
                      <li key={i}>{caution}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          <div className="grid gap-1">
            <Label htmlFor={`${id}-doctor`} className="text-base">
              {t('approve.doctorName')}
            </Label>
            <Input
              id={`${id}-doctor`}
              className="text-base md:text-base"
              autoComplete="name"
              value={name}
              aria-invalid={showShortError || undefined}
              aria-describedby={
                showShortError ? `${doctorErrorId} ${doctorHelpId}` : doctorHelpId
              }
              onChange={(e) => setName(e.target.value)}
              placeholder={t('approve.placeholder')}
            />
            {showShortError && (
              <p id={doctorErrorId} role="alert" className="text-destructive">
                {t('approve.nameTooShort')}
              </p>
            )}
            <p id={doctorHelpId} className="text-muted-foreground">
              {t('approve.nameHelp')}
            </p>
          </div>
          <div className="grid gap-1">
            <Label htmlFor={`${id}-contact`} className="text-base">
              {t('approve.contact')}
            </Label>
            <Input
              id={`${id}-contact`}
              className="text-base md:text-base"
              value={contact}
              maxLength={200}
              aria-describedby={contactHelpId}
              onChange={(e) => setContact(e.target.value)}
              placeholder={t('approve.contactPlaceholder')}
            />
            <p id={contactHelpId} className="text-muted-foreground">
              {t('approve.contactHelp')}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="text-base" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={tooShort || busy} className="text-base">
              {busy ? <LoaderCircle aria-hidden className="animate-spin" /> : <CircleCheck aria-hidden />}
              {t('approve.confirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
