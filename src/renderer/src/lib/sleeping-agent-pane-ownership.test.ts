import { describe, expect, it } from 'vitest'
import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import { makePaneKey } from '../../../shared/stable-pane-id'
import type { useAppStore } from '@/store'
import { recordTargetPaneHasLivePty } from './sleeping-agent-pane-ownership'

type AppStoreState = ReturnType<typeof useAppStore.getState>

const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_LEAF_ID = '22222222-2222-4222-8222-222222222222'

function makeRecord(
  overrides: Partial<SleepingAgentSessionRecord> = {}
): SleepingAgentSessionRecord {
  return {
    paneKey: makePaneKey('tab-1', LEAF_ID),
    tabId: 'tab-1',
    worktreeId: 'wt-1',
    agent: 'claude',
    providerSession: { key: 'session_id', id: 'sess-1' },
    prompt: 'p',
    state: 'working',
    capturedAt: 1,
    updatedAt: 1,
    origin: 'worktree-sleep',
    ...overrides
  }
}

function makeState(overrides: Partial<AppStoreState> = {}): AppStoreState {
  return { ptyIdsByTabId: {}, terminalLayoutsByTabId: {}, ...overrides } as AppStoreState
}

function leafLayout(leafId: string, ptyId?: string): Record<string, unknown> {
  return {
    root: { type: 'leaf', leafId },
    activeLeafId: leafId,
    ...(ptyId ? { ptyIdsByLeafId: { [leafId]: ptyId } } : {})
  }
}

describe('recordTargetPaneHasLivePty', () => {
  it('is true when the leaf-bound layout PTY is currently live', () => {
    const state = makeState({
      ptyIdsByTabId: { 'tab-1': ['pty-1'] },
      terminalLayoutsByTabId: { 'tab-1': leafLayout(LEAF_ID, 'pty-1') }
    } as never)
    expect(recordTargetPaneHasLivePty(makeRecord(), state)).toBe(true)
  })

  it('is true for a remote (runtime-owned) live PTY id', () => {
    const state = makeState({
      ptyIdsByTabId: { 'tab-1': ['remote:env-1@@terminal-a'] },
      terminalLayoutsByTabId: { 'tab-1': leafLayout(LEAF_ID, 'remote:env-1@@terminal-a') }
    } as never)
    expect(recordTargetPaneHasLivePty(makeRecord(), state)).toBe(true)
  })

  it('is false when the leaf has a layout binding but no live PTY (hibernated)', () => {
    // Cold-restore binding persists across hibernation; ptyIdsByTabId is empty.
    const state = makeState({
      terminalLayoutsByTabId: { 'tab-1': leafLayout(LEAF_ID, 'pty-1') }
    } as never)
    expect(recordTargetPaneHasLivePty(makeRecord(), state)).toBe(false)
  })

  it('is false when the tab has a live PTY that is not the leaf-bound one', () => {
    const state = makeState({
      ptyIdsByTabId: { 'tab-1': ['pty-sibling'] },
      terminalLayoutsByTabId: { 'tab-1': leafLayout(LEAF_ID, 'pty-1') }
    } as never)
    expect(recordTargetPaneHasLivePty(makeRecord(), state)).toBe(false)
  })

  it('claims a single-leaf tab live PTY even without a per-leaf binding', () => {
    const state = makeState({
      ptyIdsByTabId: { 'tab-1': ['pty-1'] },
      terminalLayoutsByTabId: { 'tab-1': leafLayout(LEAF_ID) }
    } as never)
    expect(recordTargetPaneHasLivePty(makeRecord(), state)).toBe(true)
  })

  it('does not attribute a split-tab live PTY to a leaf with no binding', () => {
    const state = makeState({
      ptyIdsByTabId: { 'tab-1': ['pty-x'] },
      terminalLayoutsByTabId: {
        'tab-1': {
          root: {
            type: 'split',
            direction: 'horizontal',
            first: { type: 'leaf', leafId: LEAF_ID },
            second: { type: 'leaf', leafId: OTHER_LEAF_ID },
            ratio: 0.5
          },
          activeLeafId: LEAF_ID
        }
      }
    } as never)
    expect(recordTargetPaneHasLivePty(makeRecord(), state)).toBe(false)
  })

  it('is false when record.tabId disagrees with the pane key tab', () => {
    const state = makeState({
      ptyIdsByTabId: { 'tab-1': ['pty-1'] },
      terminalLayoutsByTabId: { 'tab-1': leafLayout(LEAF_ID, 'pty-1') }
    } as never)
    expect(recordTargetPaneHasLivePty(makeRecord({ tabId: 'tab-2' }), state)).toBe(false)
  })

  it('handles legacy numeric pane keys by tab-level liveness', () => {
    const record = makeRecord({ paneKey: 'tab-1:0', tabId: 'tab-1' })
    expect(
      recordTargetPaneHasLivePty(record, makeState({ ptyIdsByTabId: { 'tab-1': ['pty-1'] } }))
    ).toBe(true)
    expect(recordTargetPaneHasLivePty(record, makeState())).toBe(false)
  })
})
