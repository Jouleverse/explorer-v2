// 交易详情页「加载失败」三态归因（2026-12-30）
//
// 背景 bug：loadTransaction() 一个 try 包住 4 个 RPC，任何一步抛错都归到
// 「交易未找到」。于是 RPC 超时 → 用户以为交易丢了；未打包交易（回执还没生成）
// → 也被说成「交易未找到」，而 v1 对 !blockHash 是「尚未确认 / 待打包」。
import { describe, it, expect } from 'vitest'
import { TransactionNotFoundError, TransactionReceiptNotFoundError } from 'viem'
import {
  classifyTxLoadError,
  txLoadTitle,
  txLoadDescription,
  txLoadRetryable,
} from '@/utils/tx-load'

const HASH = `0x${'ab'.repeat(32)}` as const

describe('classifyTxLoadError —— 三态归因', () => {
  it('TransactionNotFoundError（按 name 判）→ not-found', () => {
    const err = Object.assign(new Error('nope'), { name: 'TransactionNotFoundError' })
    expect(classifyTxLoadError(err).kind).toBe('not-found')
  })

  it('TransactionReceiptNotFoundError → pending（交易在，只是还没上块）', () => {
    const err = Object.assign(new Error('no receipt'), { name: 'TransactionReceiptNotFoundError' })
    expect(classifyTxLoadError(err).kind).toBe('pending')
  })

  it('真实 viem 错误实例同样命中（name 字段与构造器一致）', () => {
    expect(classifyTxLoadError(new TransactionNotFoundError({ hash: HASH })).kind).toBe('not-found')
    expect(classifyTxLoadError(new TransactionReceiptNotFoundError({ hash: HASH })).kind).toBe('pending')
  })

  it('普通超时错误 → network（绝不按 not-found 处理）', () => {
    expect(classifyTxLoadError(new Error('request timeout')).kind).toBe('network')
  })

  it('HTTP 502 / fetch failed 等无 name 的错误 → network', () => {
    expect(classifyTxLoadError({ message: 'HTTP request failed. Status: 502' }).kind).toBe('network')
    expect(classifyTxLoadError('boom').kind).toBe('network')
    expect(classifyTxLoadError(undefined).kind).toBe('network')
    expect(classifyTxLoadError(null).kind).toBe('network')
  })

  it('仅有 message 相似但 name 不是 NotFound 的错误不会被误判成 not-found', () => {
    // 反向自证：把「名字」这一判据拿掉（只按文案含 'not found' 猜）就会误判
    const err = { name: 'TimeoutError', message: 'transaction not found in cache' }
    expect(classifyTxLoadError(err).kind).toBe('network')
  })
})

describe('三态文案', () => {
  it('标题三分：not-found / 未确认 / 加载失败（网络不得显示「未找到」）', () => {
    expect(txLoadTitle('not-found')).toBe('交易未找到')
    expect(txLoadTitle('pending')).toBe('交易尚未确认')
    expect(txLoadTitle('network')).toBe('加载交易失败')
    expect(txLoadTitle('network')).not.toContain('未找到')
  })

  it('network 描述明确否认「不存在」并给重试指引', () => {
    const d = txLoadDescription('network', HASH, 'request timeout')
    expect(d).toContain('request timeout')
    expect(d).toContain('不是「交易不存在」')
    expect(d).toContain('重试')
  })

  it('not-found 描述给出核对哈希的动作', () => {
    expect(txLoadDescription('not-found', HASH)).toContain('核对交易哈希')
  })

  it('pending 描述说明要等出块', () => {
    expect(txLoadDescription('pending', HASH)).toContain('出块')
  })

  it('长哈希被截短，短哈希原样保留', () => {
    const d = txLoadDescription('network', HASH)
    expect(d).not.toContain(HASH)
    expect(d).toContain('0xabababab')
    expect(txLoadDescription('network', '0x1234')).toContain('0x1234')
  })

  it('只有 network 可重试', () => {
    expect(txLoadRetryable('network')).toBe(true)
    expect(txLoadRetryable('not-found')).toBe(false)
    expect(txLoadRetryable('pending')).toBe(false)
  })
})
