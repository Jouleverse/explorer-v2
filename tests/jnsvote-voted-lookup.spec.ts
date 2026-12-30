// JNSVote「是否已投票」查询的三态判定（2026-12-29）
//
// 锁定 2026-12-29 修的那个真实缺陷的语义后果：
//   checkVoted 用 multicall(allowFailure:true) 批量读 `_jti_voted`，然后
//     if (res.result && res.result[0] !== 0n) voted.add(id)
//   } catch { /* 保持空集合 */ }
//   于是「读失败」和「没投过」都变成「不在 votedProposals 里」，界面上就是
//   「投赞成/反对票」按钮照常可点 —— 点下去只会拿到 already voted 的 revert。
//
// 本文件只测纯逻辑（utils/jnsvote-vote-status.ts）。它必须能区分：
//   voted（确认已投）/ unknown（读失败，不可判定）/ 未投（读到 0）三者，
//   且**不存在**「读失败 ⇒ 未投」这条推断。
import { describe, it, expect } from 'vitest'
import {
  readVotedFlag,
  resolveVotedLookup,
  failedVotedLookup,
  lookupStatus,
} from '@/utils/jnsvote-vote-status'

const ok = (proposal: bigint) => ({ status: 'success', result: [proposal, 1n, true, 0n, '0x'] as const })
const failure = { status: 'failure', error: new Error('timeout') } as { status: string; result?: unknown }

describe('readVotedFlag — 单条判定的三态', () => {
  it('proposal !== 0 → 确认已投（true）', () => {
    expect(readVotedFlag(ok(7n))).toBe(true)
  })

  it('proposal === 0 → 确认未投（false），不是 unknown', () => {
    expect(readVotedFlag(ok(0n))).toBe(false)
  })

  it('multicall allowFailure 的失败项 → unknown（null），绝不当成未投', () => {
    expect(readVotedFlag(failure)).toBeNull()
  })

  it('缺失项（结果数组比提案数组短）→ unknown（null）', () => {
    expect(readVotedFlag(undefined)).toBeNull()
  })

  it('结果形状不认识（空数组 / 非数组 / undefined）→ unknown（null）', () => {
    expect(readVotedFlag({ status: 'success', result: [] })).toBeNull()
    expect(readVotedFlag({ status: 'success', result: undefined })).toBeNull()
    expect(readVotedFlag({ status: 'success', result: 'x' })).toBeNull()
  })

  it('status 缺省但 result 正常（allowFailure 未传时的裸值形态）→ 仍能判定', () => {
    // 反向自证：判据只看 status !== 'success' 的**明确失败**，不能把「没有 status 字段」也算失败
    expect(readVotedFlag({ result: [3n] })).toBe(true)
    expect(readVotedFlag({ result: [0n] })).toBe(false)
  })
})

describe('resolveVotedLookup — 汇总三态', () => {
  it('全部读到且都已投 → status ok，unknown 为空', () => {
    const out = resolveVotedLookup([1, 2, 3], [ok(1n), ok(2n), ok(3n)])
    expect(out.status).toBe('ok')
    expect(out.voted).toEqual([1, 2, 3])
    expect(out.unknown).toEqual([])
  })

  it('全部读到且都没投 → status ok，voted 为空（这是合法的「未投」，不是 unknown）', () => {
    const out = resolveVotedLookup([1, 2], [ok(0n), ok(0n)])
    expect(out.status).toBe('ok')
    expect(out.voted).toEqual([])
    expect(out.unknown).toEqual([])
  })

  it('部分失败 → status partial，失败的那些进 unknown，成功的照常给结论', () => {
    const out = resolveVotedLookup([1, 2, 3], [ok(2n), failure, ok(0n)])
    expect(out.status).toBe('partial')
    expect(out.voted).toEqual([1])
    expect(out.unknown).toEqual([2])
  })

  it('全部失败 → status failed，所有提案都进 unknown（一条结论都不给）', () => {
    const out = resolveVotedLookup([1, 2], [failure, failure])
    expect(out.status).toBe('failed')
    expect(out.voted).toEqual([])
    expect(out.unknown).toEqual([1, 2])
  })

  it('空提案列表 → 不算失败（ok，空结论）', () => {
    expect(resolveVotedLookup([], []).status).toBe('ok')
    expect(failedVotedLookup([]).status).toBe('ok')
  })

  it('整体抛错（multicall 本身失败）→ failed，全量 unknown', () => {
    const out = failedVotedLookup([1, 2, 3])
    expect(out.status).toBe('failed')
    expect(out.voted).toEqual([])
    expect(out.unknown).toEqual([1, 2, 3])
  })

  it('反向自证：把失败项当「未投」处理会怎样 —— 若判据返回 false 而非 null，本次用例必红', () => {
    // 这条是语义锚点：failure 的判定必须是 null；一旦有人「顺手」把 null 改成 false，
    // 「读失败」又会静默变成「未投」，本断言即失败
    expect(readVotedFlag(failure)).not.toBe(false)
    const out = resolveVotedLookup([1], [failure])
    expect(out.voted).not.toContain(1)
    expect(out.unknown).toContain(1)
  })
})

describe('lookupStatus — 计数口径', () => {
  it('unknown 0 / total 0 → ok', () => {
    expect(lookupStatus(0, 0)).toBe('ok')
  })
  it('unknown 1 / total 3 → partial', () => {
    expect(lookupStatus(1, 3)).toBe('partial')
  })
  it('unknown 3 / total 3 → failed', () => {
    expect(lookupStatus(3, 3)).toBe('failed')
  })
})
