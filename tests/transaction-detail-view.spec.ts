// 交易详情页加载失败三态（视图层，2026-12-30）
//
// 改动前：任何 RPC 失败都渲染「交易未找到」+「找不到交易: 0x…」，
// RPC 超时与交易真的不存在在界面上完全同形；未打包交易（无回执）也被说成未找到。
import { afterEach, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'

const mocks = vi.hoisted(() => ({
  getTransaction: vi.fn(),
  getTransactionReceipt: vi.fn(),
  getBlockNumber: vi.fn(),
  getBlock: vi.fn(),
}))
vi.mock('../src/config/client', () => ({ publicClient: mocks }))

import TransactionDetail from '../src/views/TransactionDetail.vue'

const HASH = `0x${'ab'.repeat(32)}`

afterEach(() => {
  vi.clearAllMocks()
})

const router = () =>
  createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
  })

const mountAt = async () => {
  const r = router()
  await r.push(`/tx/${HASH}`)
  return mount(TransactionDetail, {
    props: { hash: HASH },
    global: { plugins: [r] },
  })
}

const txFixture = () => ({
  hash: HASH,
  from: `0x${'11'.repeat(20)}`,
  to: `0x${'22'.repeat(20)}`,
  value: 1000n,
  gas: 21000n,
  gasPrice: 2_500_000_007n,
  nonce: 3,
  input: '0x',
  blockNumber: 90n,
  blockHash: `0x${'aa'.repeat(32)}`,
})

const receiptFixture = () => ({
  status: 'success',
  blockNumber: 90n,
  blockHash: `0x${'aa'.repeat(32)}`,
  gasUsed: 21000n,
  effectiveGasPrice: 2_500_000_007n,
})

it('RPC 超时：标题是「加载交易失败」，绝不写「交易未找到」，并给「重试」按钮', async () => {
  mocks.getTransaction.mockRejectedValue(new Error('request timeout'))
  mocks.getTransactionReceipt.mockRejectedValue(new Error('request timeout'))
  mocks.getBlockNumber.mockRejectedValue(new Error('request timeout'))
  const w = await mountAt()
  await flushPromises()

  expect(w.text()).toContain('加载交易失败')
  expect(w.text()).not.toContain('交易未找到')
  // 网络类失败要点明「不是交易不存在」并给下一步
  expect(w.text()).toContain('不是「交易不存在」')
  expect(w.text()).toContain('重试')
})

it('交易确实不存在：标题「交易未找到」，不给「重试」（重试无意义）', async () => {
  const nf = Object.assign(new Error('not found'), { name: 'TransactionNotFoundError' })
  mocks.getTransaction.mockRejectedValue(nf)
  mocks.getTransactionReceipt.mockRejectedValue(nf)
  mocks.getBlockNumber.mockResolvedValue(100n)
  const w = await mountAt()
  await flushPromises()

  expect(w.text()).toContain('交易未找到')
  expect(w.text()).toContain('核对交易哈希')
  expect(w.text()).not.toContain('重试')
})

it('交易已提交但无回执（未打包）：显示「交易尚未确认」，不再说成未找到', async () => {
  const rf = Object.assign(new Error('no receipt'), { name: 'TransactionReceiptNotFoundError' })
  mocks.getTransaction.mockResolvedValue(txFixture())
  mocks.getTransactionReceipt.mockRejectedValue(rf)
  mocks.getBlockNumber.mockResolvedValue(100n)
  const w = await mountAt()
  await flushPromises()

  expect(w.text()).toContain('交易尚未确认')
  expect(w.text()).not.toContain('交易未找到')
  expect(w.text()).toContain('出块')
})

it('正常交易不受影响：仍渲染字段与确认数（确认数 = 最新 - 区块 + 1）', async () => {
  mocks.getTransaction.mockResolvedValue(txFixture())
  mocks.getTransactionReceipt.mockResolvedValue(receiptFixture())
  mocks.getBlockNumber.mockResolvedValue(100n)
  mocks.getBlock.mockResolvedValue({ timestamp: 1_700_000_000n })
  const w = await mountAt()
  await flushPromises()

  expect(w.text()).toContain('交易详情')
  expect(w.text()).toContain('11 个区块')
  expect(w.text()).not.toContain('加载交易失败')
})

it('点击「重试」会重新发起 RPC（且失败态被先清掉）', async () => {
  mocks.getTransaction.mockRejectedValue(new Error('request timeout'))
  mocks.getTransactionReceipt.mockRejectedValue(new Error('request timeout'))
  mocks.getBlockNumber.mockRejectedValue(new Error('request timeout'))
  const w = await mountAt()
  await flushPromises()

  const before = mocks.getTransaction.mock.calls.length
  mocks.getTransaction.mockResolvedValue(txFixture())
  mocks.getTransactionReceipt.mockResolvedValue(receiptFixture())
  mocks.getBlockNumber.mockResolvedValue(100n)
  mocks.getBlock.mockResolvedValue({ timestamp: 1_700_000_000n })

  const retryBtn = w.findAll('button').find((b) => b.text().includes('重试'))
  expect(retryBtn).toBeTruthy()
  await retryBtn!.trigger('click')
  await flushPromises()

  expect(mocks.getTransaction.mock.calls.length).toBeGreaterThan(before)
  expect(w.text()).toContain('交易详情')
})
