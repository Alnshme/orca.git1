export function runPaneCleanupStep(cleanupErrors: unknown[], cleanup: () => void): void {
  try {
    cleanup()
  } catch (error) {
    cleanupErrors.push(error)
  }
}

export function throwPaneCleanupErrors(cleanupErrors: unknown[], message: string): void {
  if (cleanupErrors.length === 1) {
    throw cleanupErrors[0]
  }
  if (cleanupErrors.length > 1) {
    throw new AggregateError(cleanupErrors, message)
  }
}
