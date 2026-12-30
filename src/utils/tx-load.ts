/**
 * 交易详情页「加载失败」文案与动作（2026-12-30）
 *
 * 三态判定本身在 `utils/load-error.ts`（与区块详情页共用一套，避免两份分叉的
 * name 白名单）。本模块只负责交易页特有的**呈现**：标题 / 描述 / 是否给重试。
 *
 * 背景缺陷：`TransactionDetail.vue` 的 `loadTransaction()` 用一个大 `try` 包住
 * getTransaction / getTransactionReceipt / getBlockNumber / getBlock 四个 RPC，
 * 任何一步抛错都落进同一个 catch → `transaction.value = null` → 页面显示
 * 「交易未找到：找不到交易 0x…」。
 *
 * 于是「RPC 超时 / 节点 502」和「这条交易确实不存在」在界面上完全同形：
 *   - 网络抖动时用户以为交易丢了（区块链浏览器最不该撒的谎之一）；
 *   - 引导动作是「返回首页」，没有「重试」；
 *   - 未打包交易（回执还没生成）也被说成「交易未找到」，而 v1
 *     `transactionInfos.html` 对 `!result.blockHash` 显示的是「待打包 / 尚未确认」。
 */
import { classifyLoadError, loadRetryable, type LoadErrorKind } from './load-error'

/** 交易页加载失败的三态语义（与 load-error 同源，这里只是本地别名） */
export type TxLoadErrorKind = LoadErrorKind

export interface TxLoadErrorInfo {
  kind: TxLoadErrorKind
  /** 原始错误细节（可能是空串） */
  detail: string
  /** 给用户看的一句话 */
  message: string
}

/** viem 的 shortMessage / message 可能很长，取首句避免撑爆提示行 */
function firstSentence(text: string): string {
  const cut = text.split(/\n/)[0].trim()
  return cut.length > 140 ? `${cut.slice(0, 137)}…` : cut
}

/**
 * 归类交易加载错误（三态）。
 *
 * ⚠️ 默认不放过网络错误：`classifyLoadError` 把所有未知错误归 network，
 * 这里不得把它「兜底成 not-found」——把未知说成不存在，正是要修的毛病。
 */
export function classifyTxLoadError(err: unknown): TxLoadErrorInfo {
  const { kind, detail } = classifyLoadError(err)
  return { kind, detail, message: detail ? firstSentence(detail) : '' }
}

/** 页面标题（三态各一句，网络失败不得显示「未找到」） */
export function txLoadTitle(kind: TxLoadErrorKind): string {
  switch (kind) {
    case 'not-found': return '交易未找到'
    case 'pending': return '交易尚未确认'
    default: return '加载交易失败'
  }
}

/** 页面描述（含可执行动作暗示） */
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

/** 是否给「重试」按钮（委托 load-error，避免两处各写一套规则） */
export function txLoadRetryable(kind: TxLoadErrorKind): boolean {
  return loadRetryable(kind)
}
