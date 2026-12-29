// JNSVote 提案详情页视图级用例：已投状态读不到 ≠ 未投（2026-12-29）
//
// 与列表页同一个缺陷的第二处现场：详情页 `refreshVoteStatus` 用
// `checkVoted(addr, [id])` 的结果 `res.has(id)` 直接决定 voted。
// 读失败时候选集合为空 → voted=false → 渲染「投赞成票 / 投反对票」按钮。
// 本文件守「详情页也必须显式说不知道，而不是给按钮」。
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const rpc = vi.hoisted(() => ({
  votedFails: false,
  alreadyVoted: false,
}))

const walletState = vi.hoisted(() => ({
  address: '0x1111111111111111111111111111111111111111' as string | null,
  isConnected: true,
}))

vi.mock('../src/stores/wallet', () => ({
  config: {},
  useWalletStore: () => ({
    get isConnected() { return walletState.isConnected },
    get address() { return walletState.address },
    restoreConnection: async () => {},
    connect: vi.fn(),
    disconnect: vi.fn(),
    formatAddress: (a: string | null) => a ?? '',
    formatBalance: (b: bigint | null) => (b === null ? '0' : String(b)),
  }),
}))

const PROPOSAL = [1, '提案一', 'ipfs://cid1', 1n, 9_999_999n, 3n, 1n, 4n, 3n, 100n, false] as const

vi.mock('@/config/client', () => {
  const multicall = vi.fn(async (opts: { contracts: Array<{ functionName: string }>; allowFailure?: boolean }) => {
    const fn = opts.contracts[0]?.functionName
    if (fn === 'balanceOf' && opts.allowFailure === false) return [5n, 5n]
    if (fn === '_jti_voted') {
      if (rpc.votedFails) return [{ status: 'failure', error: new Error('timeout') }]
      return [{ status: 'success', result: [rpc.alreadyVoted ? 1n : 0n, 1n, true, 0n, '0x'] }]
    }
    return opts.contracts.map(() => ({ status: 'success', result: 0n }))
  })
  return {
    publicClient: {
      multicall,
      getBlockNumber: async () => 100n,
      readContract: vi.fn(async () => PROPOSAL.slice(1)),
      transport: { request: async () => [] },
    },
    wsPublicClient: { watchBlockNumber: () => () => {} },
  }
})

import JNSVoteProposalDetail from '@/views/JNSVoteProposalDetail.vue'
import JvStatusTag from '@/design-system/components/JvStatusTag.vue'
import JvActionButton from '@/design-system/components/JvActionButton.vue'
import JvHashText from '@/design-system/components/JvHashText.vue'
import JvLoading from '@/design-system/components/JvLoading.vue'
import JvPageState from '@/design-system/components/JvPageState.vue'

const stubs = {
  JvStatusTag, JvActionButton, JvHashText, JvLoading, JvPageState,
  'n-tag': true, 'n-button': true, 'n-progress': true,
  'router-link': true, RouterLink: true,
}

beforeEach(() => {
  setActivePinia(createPinia())
  rpc.votedFails = false
  rpc.alreadyVoted = false
  walletState.address = '0x1111111111111111111111111111111111111111'
  walletState.isConnected = true
})

async function mountView() {
  const w = mount(JNSVoteProposalDetail, { props: { proposalId: 1 }, global: { stubs } })
  for (let i = 0; i < 40; i++) {
    await flushPromises()
    await new Promise(r => setTimeout(r, 5))
    if (w.text().includes('提案一')) break
  }
  return w
}

const voteButtons = (w: ReturnType<typeof mountView> extends Promise<infer T> ? T : never) =>
  w.findAll('button').filter(b => /投赞成票|投反对票/.test(b.text())).length

describe('JNSVoteProposalDetail：已投状态读不到 ≠ 未投', () => {
  it('_jti_voted 读取失败 → 显示「无法确认是否已投」，不渲染投票按钮', async () => {
    rpc.votedFails = true
    const w = await mountView()
    await flushPromises()
    expect(w.text()).toContain('无法确认是否已投')
    expect(voteButtons(w)).toBe(0)
    w.unmount()
  })

  it('反向锚点：读到且未投 → 两个按钮照常渲染', async () => {
    rpc.alreadyVoted = false
    const w = await mountView()
    await flushPromises()
    expect(w.text()).not.toContain('无法确认是否已投')
    expect(voteButtons(w)).toBe(2)
    w.unmount()
  })

  it('读到且已投 → 显示「已投票」，不渲染投票按钮', async () => {
    rpc.alreadyVoted = true
    const w = await mountView()
    await flushPromises()
    expect(w.text()).toContain('已投票')
    expect(voteButtons(w)).toBe(0)
    w.unmount()
  })
})
