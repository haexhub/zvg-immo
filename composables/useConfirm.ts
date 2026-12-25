// One confirmation question at a time, shown by components/ui/confirm-dialog.
// Module-level state is safe here: askConfirmation() is only called from user actions
// in the browser, never during server rendering.
import { shallowRef } from 'vue'

export const pendingConfirm = shallowRef<{ message: string; resolve: (ok: boolean) => void } | null>(null)

export function answerConfirm(ok: boolean): void {
  const pending = pendingConfirm.value
  pendingConfirm.value = null
  pending?.resolve(ok)
}

/** Asks before a destructive action; resolves to false when dismissed. */
export function askConfirmation(message: string): Promise<boolean> {
  answerConfirm(false)
  return new Promise((resolve) => {
    pendingConfirm.value = { message, resolve }
  })
}
