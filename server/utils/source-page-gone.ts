/**
 * The source removed the page of this auction, so what it once said can no
 * longer be read. Thrown by a `fetchResult` only where the portal is known to
 * take ended lots down.
 */
export class SourcePageGoneError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SourcePageGoneError'
  }
}
