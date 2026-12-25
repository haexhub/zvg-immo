/** Entries of one edit panel, and whether they differ from what was opened. */
export function useEditForm<T extends object>(empty: () => T) {
  const open = ref(false)
  const form = ref(empty()) as Ref<T>
  const opened = ref('')
  const dirty = computed(() => open.value && JSON.stringify(form.value) !== opened.value)

  function edit(value: T): void {
    form.value = value
    opened.value = JSON.stringify(value)
    open.value = true
  }

  return { open, form, dirty, edit }
}
