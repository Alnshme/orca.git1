export type TerminalTabCloseRequest = {
  requestId: string
  tabId: string
  validateOnly?: boolean
  expectedPtyIds?: string[]
}

export type TerminalTabCloseResponse = {
  requestId: string
  error?: string
}
