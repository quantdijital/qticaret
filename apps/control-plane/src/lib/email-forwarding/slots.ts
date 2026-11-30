/**
 * A few forwards at once in this process (docs/27 M6, review D1): each
 * holds a message of up to `FORWARD_MAX_BYTES` and its rewritten copy, so
 * the inbound hook runs at most `INBOUND_SLOTS` of them; a few more wait
 * their turn, and beyond that the hook answers 503 (SNS delivers again
 * later, the message waits in the bucket).
 */

export const INBOUND_SLOTS = 3
export const INBOUND_WAITING = 20

export class SlotsFull extends Error {
  constructor() {
    super("email forwarding: too many at once")
    this.name = "SlotsFull"
  }
}

export interface Slots {
  run: <T>(work: () => Promise<T>) => Promise<T>
  /** Running now, and waiting (for the tests and a log line). */
  load: () => { running: number; waiting: number }
}

export function createSlots(size = INBOUND_SLOTS, waitingMax = INBOUND_WAITING): Slots {
  let running = 0
  const waiting: (() => void)[] = []
  const release = () => {
    const nextUp = waiting.shift()
    if (nextUp) {
      // The slot passes straight to the next one: `running` stays
      nextUp()
    } else {
      running -= 1
    }
  }
  return {
    run: async (work) => {
      if (running >= size) {
        if (waiting.length >= waitingMax) {
          throw new SlotsFull()
        }
        await new Promise<void>((resolve) => {
          waiting.push(resolve)
        })
      } else {
        running += 1
      }
      try {
        return await work()
      } finally {
        release()
      }
    },
    load: () => ({ running, waiting: waiting.length }),
  }
}
