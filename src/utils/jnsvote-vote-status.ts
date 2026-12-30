/**
 * jnsvote-vote-status.ts
 *
 * JNSVote「某地址是否已对某提案投票」查询结果的三态判定。
 *
 * 背景（真实缺陷，2026-12-29 复核）：`useJNSVote.checkVoted` 用一次 multicall
 * （`allowFailure: true`）批量查 `_jti_voted(proposal, address)`，然后
 *
 *   results.forEach((res, idx) => {
 *     if (res.result && (res.result as readonly unknown[])[0] !== 0n) voted.add(...)
 *   })
 *   } catch {
 *     // RPC 失败：保持空集合，不阻塞页面
 *   }
 *
 * 于是「读失败」和「没投过」塌成同一个状态——空集合。界面据此渲染
 * 「投赞成票 / 投反对票」按钮（`!votedProposals.has(p.id)`），用户看到的是
 * 一组可以投票的按钮，而链上其实早就投过了；点下去只会拿到
 * `already voted` 的 revert。整条链路上没有任何一个地方提示「我们没读到」。
 *
 * 与 2026-12-25 地址页转账记录（`.catch(() => [])` 把失败说成「0 笔」）是同一类错误：
 * **容错的意图是对的，但把失败静默成空值，界面就只能撒谎。**
 *
 * 本模块只做纯逻辑：把 multicall 的逐项结果（或整体抛错）判定成
 * `voted` / `unknown` / `status` 三态，调用方决定怎么呈现。
 * 语义约定：
 *   - `voted`   ：读到且 `_jti_voted(...).proposal !== 0` → 确认已投
 *   - `unknown` ：该条读取失败（allowFailure 的 failure）或结果形状不认识 → **不可判定**
 *   - 其余      ：读到且 proposal === 0 → 确认未投（不属于上面两个集合）
 * 判据里**不存在**「读失败 ⇒ 未投」这条推断。
 */

export type VotedLookupStatus = 'ok' | 'partial' | 'failed'

export interface VotedLookupOutcome {
  /** 确认已投票的提案 id */
  voted: number[]
  /** 读取失败、无法判定的提案 id（绝不可当作「未投」） */
  unknown: number[]
  /** ok=全部读到 / partial=部分失败 / failed=一条都没读到 */
  status: VotedLookupStatus
}

/** multicall(allowFailure:true) 的单个返回项形状（只取本模块用到的字段） */
export interface VotedCallResultLike {
  status?: string
  result?: unknown
}

function proposalFieldOf(result: unknown): bigint | null {
  // `_jti_voted` 返回 (proposal, voter, isFor, timestamp, hash) —— 只关心第一项
  if (!Array.isArray(result) || result.length === 0) return null
  const head = result[0]
  if (typeof head === 'bigint') return head
  if (typeof head === 'number' && Number.isInteger(head) && head >= 0) return BigInt(head)
  // 其它形状（undefined / 字符串 / 对象）一律当「读不懂」，不得推断为 0
  return null
}

/** 单个返回项判定：true=已投 / false=未投 / null=不可判定 */
export function readVotedFlag(item: VotedCallResultLike | undefined): boolean | null {
  if (!item) return null
  // allowFailure:true 时失败项是 { status: 'failure', error }，没有 result
  if (item.status !== undefined && item.status !== 'success') return null
  const proposal = proposalFieldOf(item.result)
  if (proposal === null) return null
  return proposal !== 0n
}

/** 由「逐项判定结果」汇总三态；`flags` 与 `proposalIds` 一一对应，缺失项按未知处理 */
export function resolveVotedLookup(
  proposalIds: number[],
  results: ReadonlyArray<VotedCallResultLike | undefined>,
): VotedLookupOutcome {
  const voted: number[] = []
  const unknown: number[] = []

  proposalIds.forEach((id, idx) => {
    const flag = readVotedFlag(results[idx])
    if (flag === null) unknown.push(id)
    else if (flag) voted.push(id)
  })

  return { voted, unknown, status: lookupStatus(unknown.length, proposalIds.length) }
}

/** 一条都没查（空列表）算 ok；全失败 failed；部分失败 partial */
export function lookupStatus(unknownCount: number, total: number): VotedLookupStatus {
  if (total <= 0 || unknownCount <= 0) return 'ok'
  return unknownCount >= total ? 'failed' : 'partial'
}

/** 整体请求抛错（multicall 本身失败 / 网络异常）→ 全部不可判定 */
export function failedVotedLookup(proposalIds: number[]): VotedLookupOutcome {
  return { voted: [], unknown: [...proposalIds], status: proposalIds.length > 0 ? 'failed' : 'ok' }
}
