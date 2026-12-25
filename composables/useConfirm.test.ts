import { describe, expect, it } from 'vitest'
import { answerConfirm, askConfirmation, pendingConfirm } from './useConfirm'

describe('useConfirm', () => {
  it('shows the message and resolves with the answer', async () => {
    const answer = askConfirmation('delete X?')
    expect(pendingConfirm.value?.message).toBe('delete X?')
    answerConfirm(true)
    expect(await answer).toBe(true)
    expect(pendingConfirm.value).toBeNull()
  })

  it('answers no when dismissed', async () => {
    const answer = askConfirmation('delete X?')
    answerConfirm(false)
    expect(await answer).toBe(false)
  })

  it('cancels the earlier request when a second one arrives', async () => {
    const first = askConfirmation('first')
    const second = askConfirmation('second')
    expect(await first).toBe(false)
    answerConfirm(true)
    expect(await second).toBe(true)
  })
})
