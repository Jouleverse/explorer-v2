/**
 * 只读页面的「加载失败」通用归因（2026-12-30）
 *
 * 由来：交易详情页与区块详情页都是「一个 try 包住全部 RPC，catch 里一律
 * 显示『未找到』」。于是 RPC 超时 / 节点 5xx / 限流 与「这条记录链上确实没有」
 * 在界面上完全同形——对区块链浏览器这是最不该撒的谎：用户会以为交易丢了。
 *
 * 本模块把 catch 到的 error 归成三态（find/not-found/pending/network），
 * 判定顺序「越确定的越先判」，且**未知一律归 network**：
 * 宁可让用户多点一次「重试」，也不把网络问题说成「不存在」。
 *
 * 只用 error.name 判定，不用 instanceof：跨包副本 / 打包后 instanceof 会失效，
 * 而 viem 的所有错误类都稳定带 name。
 */

export type LoadErrorKind =
  /** 链上确实没有这条记录（viem TransactionNotFoundError / BlockNotFoundError） */
  | 'not-found'
  /** 记录存在但还没被打包（TransactionReceiptNotFoundError）—— 正常中间态，不是错误 */
  | 'pending'
  /** RPC 失败 / 超时 / 未知错误 */
  | 'network'

export interface LoadErrorInfo {
  kind: LoadErrorKind
  /** 原始错误里的可读细节（viem 的 shortMessage / message），无则空串 */
  detail: string
}

/** viem 里「记录不存在」的错误名（按语义分组，便于扩展） */
const NOT_FOUND_NAMES = new Set(['TransactionNotFoundError', 'BlockNotFoundError'])
/** viem 里「交易在，但回执还没有」的错误名 */
const PENDING_NAMES = new Set(['TransactionReceiptNotFoundError'])

function nameOf(err: unknown): string {
  if (err && typeof err === 'object') {
    const n = (err as { name?: unknown }).name
    if (typeof n === 'string') return n
  }
  return ''
}

function detailOf(err: unknown): string {
  if (err && typeof err === 'object') {
    const short = (err as { shortMessage?: unknown }).shortMessage
    if (typeof short === 'string' && short) return short
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string' && msg) return msg
  }
  if (typeof err === 'string') return err
  return ''
}

export function classifyLoadError(err: unknown): LoadErrorInfo {
  const name = nameOf(err)
  const detail = detailOf(err)
  if (NOT_FOUND_NAMES.has(name)) return { kind: 'not-found', detail }
  if (PENDING_NAMES.has(name)) return { kind: 'pending', detail }
  return { kind: 'network', detail }
}

/** 只有网络类失败值得让用户立刻重试（not-found 重试白费，pending 要等出块） */
export function loadRetryable(kind: LoadErrorKind): boolean {
  return kind === 'network'
}
