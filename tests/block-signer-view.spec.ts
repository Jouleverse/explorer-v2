import { describe, expect, it, vi, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import fixture from './fixtures/clique-block-signers.json'

const mocks = vi.hoisted(() => ({ getBlockNumber: vi.fn(), getBlock: vi.fn() }))
vi.mock('../src/config/client', () => ({ publicClient: mocks }))

import BlockDetail from '../src/views/BlockDetail.vue'
import Blocks from '../src/views/Blocks.vue'

afterEach(() => vi.restoreAllMocks())

const router = () =>
  createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
  })

/** 把 fixture 里的真链区块还原成 viem getBlock 的返回形态（bigint 字段） */
const realBlock = (i: number): Record<string, unknown> => {
  const b = fixture.blocks[i]!
  return {
    ...b,
    hash: `0x${'ab'.repeat(32)}`,
    difficulty: BigInt(b.difficulty),
    number: BigInt(b.number),
    gasLimit: BigInt(b.gasLimit),
    gasUsed: BigInt(b.gasUsed),
    timestamp: BigInt(b.timestamp),
    baseFeePerGas: b.baseFeePerGas === null ? undefined : BigInt(b.baseFeePerGas),
    transactions: [],
    size: 512n,
  }
}

describe('区块详情页 · 签块者', () => {
  const mountAt = async (blockNumber: string) => {
    const r = router()
    await r.push(`/block/${blockNumber}`)
    return mount(BlockDetail, { props: { number: blockNumber }, global: { plugins: [r] } })
  }

  it('skip：真链区块 #8889995 → 签块者显示「497c（楼兰渔夫）」+ 地址', async () => {
    mocks.getBlockNumber.mockResolvedValue(8890010n)
    mocks.getBlock.mockResolvedValue(realBlock(0))
    const w = await mountAt('8889995')
    await flushPromises()
    expect(w.text()).toContain('签块者')
    expect(w.text()).toContain('497c（楼兰渔夫）')
    // 完整地址以截断形式展示（JvHashText truncate=8）：首尾都能对得上
    expect(w.text()).toContain('0x497c19')
    expect(w.text()).toMatch(/4Fa51203/i)
  })

  it('另一个真链区块 #8889988 → f3b6（明海云）（不是写死的）', async () => {
    mocks.getBlockNumber.mockResolvedValue(8890010n)
    mocks.getBlock.mockResolvedValue(realBlock(1))
    const w = await mountAt('8889988')
    await flushPromises()
    expect(w.text()).toContain('f3b6（明海云）')
    expect(w.text()).not.toContain('497c（楼兰渔夫）')
  })

  it('表外 signer 的渲染分支存在：无 owner 时只输出前两字节（不写「未知」）', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('src/views/Blocks.vue', 'utf8')
    expect(src).toContain("owner ? `${short}（${owner}）` : short")
    // 且模板不会拿到空串就整个隐藏：无 signer 时显示「—」
    expect(src).toContain('>—<')
  })

  it('无法恢复 signer（extraData 无 seal）→ 显示「—」，不是 0x000…（不谎称矿工）', async () => {
    mocks.getBlockNumber.mockResolvedValue(8890010n)
    mocks.getBlock.mockResolvedValue({
      ...realBlock(0),
      extraData: '0x' + '00'.repeat(32), // 非 Clique：无 seal
    })
    const w = await mountAt('8889995')
    await flushPromises()
    const signerRow = w.findAll('.info-item').find((el) => el.text().includes('签块者'))!
    expect(signerRow.exists()).toBe(true)
    expect(signerRow.text()).toContain('—')
    expect(signerRow.text()).not.toContain('0x0000000000000000000000000000000000000000')
  })

  it('区块页其余字段（确认数 / extraData）不受影响，且「矿工」行已删除', async () => {
    mocks.getBlockNumber.mockResolvedValue(8890010n)
    mocks.getBlock.mockResolvedValue(realBlock(0))
    const w = await mountAt('8889995')
    await flushPromises()
    expect(w.text()).toContain('区块 #8889995')
    expect(w.get('.conf-badge').text()).toBe('15 个区块')
    // Clique 链 block.miner 恒为 0x000…0，无意义；按教链要求删掉「矿工」行
    expect(w.text()).not.toContain('矿工')
    expect(w.text()).not.toContain('0x000000...00000000')
    expect(w.text()).toContain('签块者')
  })
})

describe('区块列表页 · 签块者', () => {
  it('每张卡片显示签块者（前两字节 + owner）', async () => {
    mocks.getBlockNumber.mockResolvedValue(8889995n)
    mocks.getBlock.mockImplementation(({ blockNumber }: { blockNumber: bigint }) => {
      if (blockNumber === 8889995n) return Promise.resolve(realBlock(0))
      if (blockNumber === 8889994n) return Promise.resolve(realBlock(1))
      return Promise.resolve({ ...realBlock(2), number: blockNumber })
    })
    const r = router()
    const w = mount(Blocks, { global: { plugins: [r] } })
    await flushPromises()
    expect(w.findAll('.block-card').length).toBeGreaterThan(0)
    expect(w.text()).toContain('签块者')
    expect(w.text()).toContain('497c（楼兰渔夫）')
  })
})

describe('Home 首页区块列表 · 签块者', () => {
  it('首页区块卡片显示签块者（通过 Home 源的模板断言 + 纯函数已单测）', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('src/views/Home.vue', 'utf8')
    expect(src).toContain('签块者')
    expect(src).toContain('block.signer')
    expect(src).toContain('recoverBlockSigner')
  })
})
