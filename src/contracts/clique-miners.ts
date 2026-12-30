/**
 * Clique 出块者（signer）→ owner 昵称对照表
 *
 * 数据源：https://github.com/Jouleverse/audit/blob/main/audit_network.py 的
 * `core_nodes` 列表里 `type == 'miner'` 的 15 条（`signer` → `owner`）。
 * 快照日期：2026-12-30（对应 audit 仓库 main 分支 commit 76e9b49「update nodes」）。
 *
 * ⚠️ 这是**静态快照**，不是链上真值：
 *   - audit 仓库更新后本表需要手工同步（owner 是现实身份，链上没有）
 *   - 表里没有的 signer 不是「非法出块者」，只是还没登记昵称 —— 界面必须
 *     照常展示地址（前两字节），不能因为查不到 owner 就不显示签块者
 *   - 键一律小写（地址大小写不敏感，匹配前先 lowercase）
 *
 * 生成方式：从 audit_network.py 里正则抓 `owner` / `type` / `signer` 三元组，
 * 只取 `type == 'miner'`，然后按 signer 小写归并。
 */
export const CLIQUE_MINER_OWNERS: Readonly<Record<string, string>> = {
  '0x8d6a6f3d18f0d378ecb75796c4ebc8f54fba7700': 'Koant',
  '0x497c19a8157f2c839ec57bf6fb0f26c44fa51203': '楼兰渔夫',
  '0x3fc084c968e77f264803ef5af09e6d6f05228bea': 'Menger',
  '0x002ed4ea787fd611f44a8277b5e204aad5c81717': 'li17',
  '0xf3b67b1e625a8ffe7af9645e9e1432d145f2046a': '明海云',
  '0x28d314d2b00eed89041843d4cd7b9de91170f37a': 'Jacky',
  '0x87d973cad9fe24252f5e4bfbd43b66bf31718886': '火星',
  '0x93196aeeb56fe0f5672d84b8f50c123b5da50329': '谢勇',
  '0x85db5d64bd1a2652a75c4a7e12eeba2f43c57bc4': '教链',
  '0x0ac52a05a4f87404b03dd58a7ac1427429522222': 'Jeff',
  '0x08c1938546708f0b3c6f49703d1c19f79d90ac04': 'kylin',
  '0x6c1094955e6d5ffd62729f642ee78b8237f82d7c': 'cijin',
  '0x5bc3930448ce53c970acd41c1f80aba6ab3c523f': '剪云为裳',
  '0xff42f7a9fd1afdeed1568805fa8dce67e3dbc188': '微尘',
  '0x690e514cc99293a49620d46a1f70c2c5e968359d': 'Bataroc',
}

/** 查 owner 昵称：未登记返回 null（调用方据此省略括号，而不是显示「未知」） */
export function minerOwnerOf(address: string | null | undefined): string | null {
  if (!address) return null
  const key = address.trim().toLowerCase()
  if (!key) return null
  return CLIQUE_MINER_OWNERS[key] ?? null
}
