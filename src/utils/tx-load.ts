/**
 * 交易详情页「加载失败」归因（2026-12-30）
 *
 * 现状缺陷：`TransactionDetail.vue` 的 `loadTransaction()` 用一个大 `try` 包住
 * getTransaction / getTransactionReceipt / getBlockNumber / getBlock 四个 RPC，
 * 任何一步抛错都落进同一个 catch → `transaction.value = null` → 页面显示
 * 「交易未找到：找不到交易 0x…」。
 *
 * 于是「RPC 超时 / 节点 502」和「这条交易确实不存在」在界面上完全同形：
 *   - 网络抖动时用户以为交易丢了（对区块链浏览器来说这是最不该撒的谎之一）；
 *   - 重试引导成「返回首页」，没有「重试」；
 *   - 更反差的是同一页的「未确认交易」路径（receipt 查不到）**也被当成交易未找到**，
 *     而 v1 `transactionInfos.html` 对 `!result.blockHash` 是显示「尚未确认 / 待打包」。
 *
 * 本模块只做一件事：把 catch 到的 error 归类成三态，让视图能说人话，
 * 且**默认不放过网络错误**（无法判定的错误一律按网络/未知处理，不按「不存在」处理——
 * 把未知说成不存在，就是我们要修的那个毛病）。
 */

/** 加载失败的三种语义 */
export type TxLoadErrorKind =
  /** 链上确实没有这条交易（viem 的 TransactionNotFoundError） */
  | 'not-found'
  /** 交易存在但还没被打包（还没有回执）——不是错误，是正常中间态 */
  | 'pending'
  /** RPC 失败 / 超时 / 未知错误 */
  | 'network'

export interface TxLoadErrorInfo {
  kind: TxLoadErrorKind
  /** 给用户看的一句话（含后续动作暗示） */
  message: string
}

/** viem 错误名（用 name 判定而非 instanceof：跨包副本 / 打包后 instanceof 会失效） */
const NOT_FOUND_NAMES = new Set(['TransactionNotFoundError'])
const RECEIPT_NOT_FOUND_NAMES = new Set(['TransactionReceiptNotFoundError'])

function errorName(err: unknown): string {
  if (err && typeof err === 'object') {
    const name = (err as { name?: unknown }).name
    if (typeof name === 'string') return name
  }
  return ''
}

function errorDetail(err: unknown): string {
  if (err && typeof err === 'object') {
    const msg = (err as { shortMessage?: unknown }).shortMessage
    if (typeof msg === 'string' && msg) return msg
    const m = (err as { message?: unknown }).message
    if (typeof m === 'string' && m) return m
  }
  if (typeof err === 'string') return err
  return ''
}

/**
 * 归类交易加载错误。
 *
 * 判定顺序（越确定的越先判）：
 *   1. TransactionNotFoundError        → not-found（链上确实没有）
 *   2. TransactionReceiptNotFoundError → pending（交易在 mempool，还没上块）
 *   3. 其它一切                        → network（含超时、HTTP 5xx、解析失败）
 *
 * 第 3 条是有意「宽进」：宁可把「不存在」误报成网络问题让用户重试一次，
 * 也不把网络问题说成「这条交易不存在」——后者会让用户以为钱没了。
 */
export function classifyTxLoadError(err: unknown): TxLoadErrorInfo {
  const name = errorName(err)
  const detail = errorDetail(err)

  if (NOT_FOUND_NAMES.has(name)) {
    return {
      kind: 'not-found',
      message: detail || '链上没有这条交易，请核对交易哈希是否正确',
    }
  }

  if (RECEIPT_NOT_FOUND_NAMES.has(name)) {
    return {
      kind: 'pending',
      message: detail || '交易已提交但尚未打包，稍后重试查看',
    }
  }

  return {
    kind: 'network',
    message: detail || 'RPC 读取失败（节点超时或不可用），请重试',
  }
}

/**
 * 页面标题（依据三态给出，避免「网络挂了」也说成「交易未找到」）
 */
export function txLoadTitle(kind: TxLoadErrorKind): string {
  switch (kind) {
    case 'not-found': return '交易未找到'
    case 'pending': return '交易尚未确认'
    default: return '加载交易失败'
  }
}

/**
 * 页面描述（标题下方的说明，含可执行动作暗示）
 */
export function txLoadDescription(kind: TxLoadErrorKind, hash: string, detail?: string): string {
  const short = hash.length > 18 ? `${hash.slice(0, 10)}…${hash.slice(-6)}` : hash
  switch (kind) {
    case 'not-found':
      return `${detail || '找不到交易'}：${short}。请核对交易哈希是否正确。`
    case 'pending':
      return `${detail || '交易尚未打包'}：${short}。节点出块后即可查看回执。`
    default:
      return `读取交易 ${short} 时 RPC 失败${detail ? `（${detail}）` : ''}。这不是「交易不存在」，请重试。`
  }
}

/**
 * 是否应该给「重试」按钮：只有网络类失败值得让用户立刻重试。
 * pending 重试也没用（要等出块），not-found 重试是白费。
 */
export function txLoadRetryable(kind: TxLoadErrorKind): boolean {
  return kind === 'network'
}
