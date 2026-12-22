import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useLeaveQuestion } from '@/lib/unsavedChanges'

/** Asks before a link leaves a screen with unsaved changes. The safe answer has the focus. */
export function UnsavedChangesDialog() {
  const { t } = useTranslation()
  const { isAsking, stay, leave } = useLeaveQuestion()
  return (
    <Dialog open={isAsking} onOpenChange={(open) => !open && stay()}>
      <DialogContent showCloseButton={false} className="text-base">
        <DialogHeader>
          <DialogTitle>{t('common.unsavedTitle')}</DialogTitle>
          <DialogDescription>{t('common.unsavedBody')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="destructive" className="sm:order-1" onClick={leave}>
            {t('common.unsavedLeave')}
          </Button>
          <Button autoFocus onClick={stay} className="sm:order-2">
            {t('common.unsavedStay')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
