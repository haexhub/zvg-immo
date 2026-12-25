// One confirmation question at a time, shown by components/ConfirmDialog.vue.
// Module-level state is safe here: askConfirmation() is only called from user actions
// in the browser, never during server rendering.
import { shallowRef } from 'vue'

/** Replaces the deletion wording for a question that loses no data. */
export interface ConfirmLabels {
  title: string
  confirm: string
}

export const pendingConfirm = shallowRef<{
  message: string
  labels?: ConfirmLabels
  resolve: (ok: boolean) => void
} | null>(null)

export function answerConfirm(ok: boolean): void {
  const pending = pendingConfirm.value
  pendingConfirm.value = null
  pending?.resolve(ok)
}

/** Asks before a destructive or costly action; resolves to false when dismissed. */
export function askConfirmation(message: string, labels?: ConfirmLabels): Promise<boolean> {
  answerConfirm(false)
  return new Promise((resolve) => {
    pendingConfirm.value = { message, labels, resolve }
  })
}
