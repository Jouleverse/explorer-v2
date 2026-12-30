/**
 * Clique 出块者（signer）→ owner 昵称对照表 —— **静态配置，数据在同目录 JSON**
 *
 * 数据文件：`src/config/clique-miners.json`（改它 → 提 PR → 走正常合并流程）。
 * 本文件只是类型化的读取入口，不写数据。
 *
 * ⚠️ 这是**静态快照**，不是链上真值：
 *   - owner 是现实身份，链上没有；audit 仓库（Jouleverse/audit）更新后需同步改 JSON
 *   - 表里没有的 signer 不是「非法出块者」，只是还没登记昵称 —— 界面必须照常
 *     显示地址前两字节，不能因为查不到 owner 就不显示签块者
 *   - 键一律小写（地址大小写不敏感，匹配前先 lowercase）
 *
 * 为什么不放 `src/contracts/`：那里是**合约**（ABI/地址/部署清单）代码，
 * owner 昵称是运营侧静态配置，混在一起找不着。配置都归 `src/config/`。
 */

import raw from './clique-miners.json'

/** 数据源与快照日期（随 JSON 一起改） */
export const CLIQUE_MINER_SOURCE = raw.source
export const CLIQUE_MINER_UPDATED_AT = raw.updatedAt

/** signer（小写）→ owner 昵称 */
export const CLIQUE_MINER_OWNERS: Readonly<Record<string, string>> = raw.miners

/** 查 owner 昵称：未登记返回 null（调用方据此省略括号，而不是显示「未知」） */
export function minerOwnerOf(address: string | null | undefined): string | null {
  if (!address) return null
  const key = address.trim().toLowerCase()
  if (!key) return null
  return CLIQUE_MINER_OWNERS[key] ?? null
}
