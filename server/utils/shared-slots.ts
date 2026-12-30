/** A limit shared by everyone holding the same instance, served in order of
 *  arrival: runs that share the time also share it. */
export function createSharedSlots() {
  let active = 0
  const waiting: Array<{ limit: number; start: () => void }> = []

  function startWaiting(): void {
    while (waiting.length > 0 && active < waiting[0]!.limit) {
      active++
      waiting.shift()!.start()
    }
  }

  return async function withSlot<T>(limit: number, fn: () => Promise<T>): Promise<T> {
    await new Promise<void>((start) => {
      waiting.push({ limit, start })
      startWaiting()
    })
    try {
      return await fn()
    } finally {
      active--
      startWaiting()
    }
  }
}
