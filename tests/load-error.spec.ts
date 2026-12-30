// 只读页面加载失败的通用归因（2026-12-30）
// 三态：not-found（确实没有）/ pending（还没打包）/ network（RPC 挂了）
import { describe, it, expect } from 'vitest'
import { TransactionNotFoundError, TransactionReceiptNotFoundError, BlockNotFoundError } from 'viem'
import { classifyLoadError, loadRetryable } from '@/utils/load-error'

describe('classifyLoadError', () => {
  it('交易不存在 → not-found', () => {
    expect(classifyLoadError(new TransactionNotFoundError({ hash: '0x01' })).kind).toBe('not-found')
  })

  it('区块不存在 → not-found（与交易共用同一类判定）', () => {
    expect(classifyLoadError(new BlockNotFoundError({ blockNumber: 1n })).kind).toBe('not-found')
  })

  it('回执不存在 → pending（交易已提交未打包）', () => {
    expect(classifyLoadError(new TransactionReceiptNotFoundError({ hash: '0x01' })).kind).toBe('pending')
  })

  it('超时 / HTTP 5xx / 裸字符串 / null → network', () => {
    expect(classifyLoadError(new Error('request timeout')).kind).toBe('network')
    expect(classifyLoadError({ message: 'HTTP 502' }).kind).toBe('network')
    expect(classifyLoadError('boom').kind).toBe('network')
    expect(classifyLoadError(undefined).kind).toBe('network')
    expect(classifyLoadError(null).kind).toBe('network')
  })

  it('只按 name 判定：文案里有 not found 但 name 是超时 → 不误判成 not-found', () => {
    const err = { name: 'TimeoutError', message: 'snapshot not found in cache' }
    expect(classifyLoadError(err).kind).toBe('network')
  })

  it('取 shortMessage 优先于 message', () => {
    const err = { name: 'X', shortMessage: '短说明', message: '长说明' }
    expect(classifyLoadError(err).detail).toBe('短说明')
    expect(classifyLoadError({ name: 'X', message: '长说明' }).detail).toBe('长说明')
    expect(classifyLoadError(new Error('')).detail).toBe('')
  })
})

describe('loadRetryable', () => {
  it('只有 network 可重试', () => {
    expect(loadRetryable('network')).toBe(true)
    expect(loadRetryable('not-found')).toBe(false)
    expect(loadRetryable('pending')).toBe(false)
  })
})
