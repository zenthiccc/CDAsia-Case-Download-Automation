/** Cancellation helpers shared by the engine (no Electron imports). */

export class AbortError extends Error {
  constructor(message = 'Aborted') {
    super(message)
    this.name = 'AbortError'
  }
}

export function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return err instanceof AbortError || Boolean(signal?.aborted)
}

/** Resolve after `ms`, or reject with AbortError as soon as `signal` aborts. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  const t = timeout(ms, signal)
  return t.promise.then(() => undefined)
}

/**
 * A cancellable timer for use in Promise.race. Call `cancel()` in a `finally` so a race that was won
 * by the other promise doesn't leave a long timer (or an abort listener) behind.
 */
export function timeout(
  ms: number,
  signal?: AbortSignal
): { promise: Promise<'timeout'>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined

  const promise = new Promise<'timeout'>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AbortError())
      return
    }
    onAbort = (): void => {
      clearTimeout(timer)
      reject(new AbortError())
    }
    timer = setTimeout(() => {
      if (onAbort) signal?.removeEventListener('abort', onAbort)
      resolve('timeout')
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
  // The race may have been decided already when this rejects; don't report it as unhandled.
  promise.catch(() => {})

  return {
    promise,
    cancel: (): void => {
      clearTimeout(timer)
      if (onAbort) signal?.removeEventListener('abort', onAbort)
    }
  }
}
