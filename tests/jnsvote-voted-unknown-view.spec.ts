// JNSVote 视图级用例：**已投票状态读不到时不得当作「未投」**（2026-12-29）
//
// 今天修的真实缺陷（composable 层）：checkVoted 的 multicall(allowFailure:true)
// 把失败项和「未投」都写成「不在 votedProposals 里」，而界面正是用
// `!votedProposals.has(p.id)` 决定要不要渲染「投赞成票 / 投反对票」。
// 结果：RPC 单条失败时，用户看到的是一组可点的投票按钮 —— 点下去只会
// 在链上 revert `already voted`，或者让「已投过」的人误以为没投。
//
// 本文件只有 3 条，守的是「用户可见后果」：
//   ① 单条失败 → 页面出现「已投票状态读取失败」警示，且该提案不渲染投票按钮
//   ② 全部失败 → 同上（且说明里点名了数量）
//   ③ 都读到了且没投 → 投票按钮照常出现（反向锚点：不能因为加了警示就一律隐藏）
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const rpc = vi.hoisted(() => ({
  // 逐项返回：null=该项读取失败（allowFailure 的 failure）
  votedResults: [] as Array<null | bigint>,
  getCount: 0,
}))

const walletState = vi.hoisted(() => ({
  isConnected: true,
  address: '0x1111111111111111111111111111111111111111' as string | null,
}))

vi.mock('../src/stores/wallet', () => ({
  config: {},
  useWalletStore: () => ({
    get isConnected() { return walletState.isConnected },
    get address() { return walletState.address },
    connect: vi.fn(),
    disconnect: vi.fn(),
    restoreConnection: async () => {},
    formatAddress: (a: string | null) => a ?? '',
    formatBalance: (b: bigint | null) => (b === null ? '0' : String(b)),
  }),
}))

const PROPOSALS = [
  // id, title, link, timeBegin, timeEnd, for, against, jnsVoted, jnsVotedFor, totalJNS, disabled
  [1, '提案一', 'ipfs://cid1', 1n, 9_999_999n, 3n, 1n, 4n, 3n, 100n, false],
  [2, '提案二', 'ipfs://cid2', 1n, 9_999_999n, 5n, 0n, 5n, 5n, 100n, false],
] as const

vi.mock('@/config/client', () => {
  const multicall = vi.fn(async (opts: { contracts: Array<{ functionName: string; args?: unknown[] }>; allowFailure?: boolean }) => {
    const fn = opts.contracts[0]?.functionName
    // 资格检查（allowFailure:false → 直接返回裸值数组）：JTI / JNS 余额都 > 0
    if (fn === 'balanceOf' && opts.allowFailure === false) return [5n, 5n]
    if (fn === '_totalProposals') return [BigInt(PROPOSALS.length)]
    if (fn === '_proposals') {
      return opts.contracts.map((c) => {
        const id = Number(c.args?.[0] ?? 0)
        const p = PROPOSALS.find(x => x[0] === id)!
        return { status: 'success', result: p.slice(1) }
      })
    }
    if (fn === '_jti_voted') {
      return opts.contracts.map((c, i) => {
        const val = rpc.votedResults[i]
        if (val === null) return { status: 'failure', error: new Error('timeout') }
        return { status: 'success', result: [val ?? 0n, 1n, true, 0n, '0x'] }
      })
    }
    // 徽章枚举（tokenOfOwnerByIndex / tokenURI）等：给个成功空值
    return opts.contracts.map(() => ({ status: 'success', result: 0n }))
  })
  return {
    publicClient: {
      multicall,
      getBlockNumber: async () => 100n,
      getBlock: async () => ({ number: 100n, timestamp: 1n, hash: '0x' + 'ab'.repeat(32), extraData: '0x' }),
      getBalance: async () => 0n,
      readContract: vi.fn(async () => 5n),
      transport: { request: async () => [] },
    },
    wsPublicClient: { watchBlockNumber: () => () => {} },
    rpcOk: { value: true },
  }
})

vi.mock('@wagmi/core', () => ({
  watchAccount: () => () => {},
}))
vi.mock('viem/actions', () => ({
  watchBlockNumber: () => () => {},
}))

import JNSVote from '@/views/JNSVote.vue'
import JvStatusTag from '@/design-system/components/JvStatusTag.vue'
import JvActionButton from '@/design-system/components/JvActionButton.vue'
import JvHashText from '@/design-system/components/JvHashText.vue'

const stubs = {
  JNSVoteGuide: true,
  JNSVoteGovernancePanel: true,
  'n-tag': true,
  'n-button': true,
  'n-progress': true,
  JvStatusTag,
  JvActionButton,
  JvHashText,
  'router-link': true,
  RouterLink: true,
}

beforeEach(() => {
  setActivePinia(createPinia())
  rpc.votedResults = [0n, 0n]
  rpc.getCount = 0
  walletState.isConnected = true
  walletState.address = '0x1111111111111111111111111111111111111111'
})

async function mountView() {
  const w = mount(JNSVote, { global: { stubs, config: { globalProperties: { $router: { push: vi.fn() } } } } })
  // 等异步：loadProposals → restoreConnection → checkEligibility → checkVoted
  for (let i = 0; i < 40; i++) {
    await flushPromises()
    await new Promise(r => setTimeout(r, 5))
    if (w.text().includes('提案二')) break
  }
  return w
}

describe('JNSVote 视图：已投状态读不到 ≠ 未投', () => {
  it('单条 _jti_voted 读取失败 → 出现警示，且该提案不渲染投票按钮', async () => {
    rpc.votedResults = [null, 0n]
    const w = await mountView()
    await flushPromises()

    const text = w.text()
    expect(text).toContain('已投票状态读取失败')
    expect(text).toContain('1 个')
    // 提案列表倒序先行（#2 在前），votedResults[0] 对应 #2 → #2 状态未知不得有按钮；
    // 剩下 #1 一提到两个按钮（赞成 / 反对）
    expect(w.findAll('button').filter(b => /投赞成票|投反对票/.test(b.text())).length).toBe(2)
    w.unmount()
  })

  it('全部 _jti_voted 读取失败 → 两个提案都不渲染投票按钮', async () => {
    rpc.votedResults = [null, null]
    const w = await mountView()
    await flushPromises()
    expect(w.text()).toContain('2 个')
    expect(w.findAll('button').filter(b => /投赞成票|投反对票/.test(b.text())).length).toBe(0)
    w.unmount()
  })

  it('反向锚点：两条都读到且未投 → 投票按钮照常渲染（2 个提案 × 2 个按钮）', async () => {
    rpc.votedResults = [0n, 0n]
    const w = await mountView()
    await flushPromises()
    expect(w.text()).not.toContain('已投票状态读取失败')
    expect(w.findAll('button').filter(b => /投赞成票|投反对票/.test(b.text())).length).toBe(4)
    w.unmount()
  })
})
