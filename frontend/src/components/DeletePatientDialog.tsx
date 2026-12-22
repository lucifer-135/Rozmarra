import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LoaderCircle, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { deletePatient } from '@/api/client'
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
import { showToast } from '@/lib/toast'

/** Confirmation dialog for deleting a local patient from this computer. */
export function DeletePatientDialog({
  patientId,
  patientName,
}: {
  patientId: string
  patientName: string
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)

  const remove = useMutation({
    mutationFn: () => deletePatient(patientId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['patients'] })
      queryClient.removeQueries({ queryKey: ['patient', patientId] })
      queryClient.removeQueries({ queryKey: ['patient-record', patientId] })
      setOpen(false)
      showToast(t('patient.deletedToast', { name: patientName }))
      void navigate('/patients')
    },
  })

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive" className="text-base">
          <Trash2 aria-hidden />
          {t('patient.deleteButton')}
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="text-base">
        <DialogHeader>
          <DialogTitle className="text-xl">
            {t('patient.deleteTitle', { name: patientName })}
          </DialogTitle>
          <DialogDescription className="text-base">
            {t('patient.deleteDescription', { name: patientName })}
          </DialogDescription>
        </DialogHeader>
        {remove.isError && (
          <p role="alert" className="text-base text-destructive">
            {remove.error instanceof Error ? remove.error.message : t('common.errorBody')}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="text-base"
            disabled={remove.isPending}
            onClick={() => setOpen(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="text-base"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            {remove.isPending ? (
              <LoaderCircle aria-hidden className="animate-spin" />
            ) : (
              <Trash2 aria-hidden />
            )}
            {t('patient.deleteConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
