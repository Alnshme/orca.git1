import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import { makePaneKey } from '../../../shared/stable-pane-id'
import { useAppStore } from '@/store'
import { resumeSleepingAgentSessionsForWorktree } from './resume-sleeping-agent-session'

// Why: the helper-level guard (recordTargetPaneHasLivePty) is unit-tested in
// sleeping-agent-pane-ownership.test.ts, but its wiring into the resume loop —
// which must skip (launched=0, record retained) a BACKGROUND-tab record whose
// target leaf still holds a live PTY that the active-surface ownership guards
// miss — is only exercised here. Lives in a new file so the 800-line ceiling of
// resume-sleeping-agent-session.test.ts is not bumped.

const initialAppStoreState = useAppStore.getState()
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const SIBLING_LEAF_ID = '22222222-2222-4222-8222-222222222222'

afterEach(() => {
  vi.unstubAllGlobals()
  useAppStore.setState(initialAppStoreState, true)
})

function makeRecord(
  overrides: Partial<SleepingAgentSessionRecord> = {}
): SleepingAgentSessionRecord {
  return {
    paneKey: makePaneKey('tab-1', LEAF_ID),
    tabId: 'tab-1',
    worktreeId: 'wt-1',
    agent: 'claude',
    providerSession: { key: 'session_id', id: 'sess-1' },
    prompt: 'finish the task',
    state: 'working',
    capturedAt: 1,
    updatedAt: 1,
    ...overrides
  }
}

function makeTerminalTab(id: string): Record<string, unknown> {
  return {
    id,
    ptyId: null,
    worktreeId: 'wt-1',
    title: 'shell',
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: 1
  }
}

// Why: tab-1 is a BACKGROUND tab (tab-2 is the active surface), so the
// active-surface ownership guard never claims it — only the live-PTY guard can.
function makeBackgroundTabState(
  livePtyIdsByLeafId: Record<string, string>
): Record<string, unknown> {
  const tabPtyIds = [...new Set(Object.values(livePtyIdsByLeafId))]
  return {
    activeWorktreeId: 'wt-1',
    activeTabType: 'terminal',
    activeTabId: 'tab-2',
    activeTabIdByWorktree: { 'wt-1': 'tab-2' },
    tabsByWorktree: { 'wt-1': [makeTerminalTab('tab-1'), makeTerminalTab('tab-2')] },
    ptyIdsByTabId: { 'tab-1': tabPtyIds },
    terminalLayoutsByTabId: {
      'tab-1': {
        root: {
          type: 'split',
          direction: 'horizontal',
          first: { type: 'leaf', leafId: LEAF_ID },
          second: { type: 'leaf', leafId: SIBLING_LEAF_ID },
          ratio: 0.5
        },
        activeLeafId: LEAF_ID,
        expandedLeafId: null,
        ptyIdsByLeafId: livePtyIdsByLeafId
      }
    }
  }
}

describe('resumeSleepingAgentSessionsForWorktree live-PTY skip guard', () => {
  it('skips a background-tab record whose target leaf holds a live local PTY', () => {
    const record = makeRecord({ origin: 'live' })
    useAppStore.setState({
      ...makeBackgroundTabState({ [LEAF_ID]: 'local-pty' }),
      sleepingAgentSessionsByPaneKey: { [record.paneKey]: record }
    } as never)

    const launched = resumeSleepingAgentSessionsForWorktree('wt-1')

    const state = useAppStore.getState()
    expect(launched).toBe(0)
    expect(state.tabsByWorktree['wt-1']).toHaveLength(2)
    expect(state.sleepingAgentSessionsByPaneKey[record.paneKey]).toBe(record)
  })

  it('skips a background-tab record whose target leaf holds a live runtime-owned PTY', () => {
    const record = makeRecord({ origin: 'live' })
    useAppStore.setState({
      ...makeBackgroundTabState({ [LEAF_ID]: 'remote:env-1@@terminal-7' }),
      sleepingAgentSessionsByPaneKey: { [record.paneKey]: record }
    } as never)

    const launched = resumeSleepingAgentSessionsForWorktree('wt-1')

    const state = useAppStore.getState()
    expect(launched).toBe(0)
    expect(state.sleepingAgentSessionsByPaneKey[record.paneKey]).toBe(record)
  })

  it('still resumes when only a sibling leaf holds a live PTY (no over-fire)', () => {
    const record = makeRecord({ origin: 'live' })
    useAppStore.setState({
      ...makeBackgroundTabState({ [SIBLING_LEAF_ID]: 'sibling-pty' }),
      sleepingAgentSessionsByPaneKey: { [record.paneKey]: record }
    } as never)

    const launched = resumeSleepingAgentSessionsForWorktree('wt-1')

    const state = useAppStore.getState()
    expect(launched).toBe(1)
    expect(state.sleepingAgentSessionsByPaneKey[record.paneKey]).toBeUndefined()
  })
})
