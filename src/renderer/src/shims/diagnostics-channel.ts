// Why: Vite externalizes node:diagnostics_channel in the renderer. lru-cache@11
// (pulled in by @xterm/addon-ligatures) calls channel() at module load and
// crashes the whole UI with "channel is not a function" on a white screen.

type Channel = {
  hasSubscribers: boolean
  subscribe: (..._args: unknown[]) => void
  unsubscribe: (..._args: unknown[]) => void
  publish: (..._args: unknown[]) => void
  bindStore: (..._args: unknown[]) => void
  unbindStore: (..._args: unknown[]) => void
  runStores: <T>(fn: () => T, ..._args: unknown[]) => T
}

type TracingChannel = {
  hasSubscribers: boolean
  subscribe: (..._args: unknown[]) => void
  unsubscribe: (..._args: unknown[]) => void
  traceSync: <T>(fn: () => T, ..._args: unknown[]) => T
  tracePromise: <T>(fn: () => Promise<T>, ..._args: unknown[]) => Promise<T>
  traceCallback: <T>(fn: () => T, ..._args: unknown[]) => T
}

function createChannel(): Channel {
  return {
    hasSubscribers: false,
    subscribe() {},
    unsubscribe() {},
    publish() {},
    bindStore() {},
    unbindStore() {},
    runStores(fn) {
      return fn()
    }
  }
}

function createTracingChannel(): TracingChannel {
  return {
    hasSubscribers: false,
    subscribe() {},
    unsubscribe() {},
    traceSync(fn) {
      return fn()
    },
    tracePromise(fn) {
      return fn()
    },
    traceCallback(fn) {
      return fn()
    }
  }
}

export function channel(_name: string): Channel {
  return createChannel()
}

export function tracingChannel(_name: string): TracingChannel {
  return createTracingChannel()
}

export default {
  channel,
  tracingChannel
}
