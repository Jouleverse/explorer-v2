/**
 * 区块签块者（block signer）恢复 —— Clique PoA
 *
 * Jouleverse 是 Clique 权威证明链：`block.miner`（coinbase）恒为 0x000…000，
 * **不承载出块者**（`Validators.vue` 也这么写）。真正的出块者是 extraData
 * 尾部 65 字节 seal 的签名人：
 *
 *   extraData = 32 字节 vanity + [N×20 字节检查点签名人列表，仅检查点块] + 65 字节 seal(r||s||v)
 *
 * 恢复步骤（与 geth `clique.SealHash` 一致）：
 *   1. 取区块头 RLP（15 或 16 字段；有 baseFeePerGas 的区块要带上 EIP-1559 那个字段）
 *   2. 其中 extraData 换成**去掉 65 字节 seal** 的部分
 *   3. sealHash = keccak256(rlp(header'))
 *   4. 用 seal 的 r||s||v 对该 hash 做 ecrecover → signer 地址
 *
 * 实链自证（2026-12-30）：抽样 6 个区块恢复出的 signer 全部命中所属 epoch
 * 检查点签名人列表（Block 8889995 → 0x497c19…203，直到 8889946 → 0x08c193…c04）。
 *
 * 本模块**不做任何 RPC**：输入就是一个含区块头字段的对象（viem 的 getBlock 结果）。
 */

import {
  getAddress,
  hexToBytes,
  keccak256,
  recoverAddress,
  toRlp,
  type Address,
  type Hex,
} from 'viem'

/** 恢复签名需要的区块头字段（viem `getBlock` 的返回里全都有） */
export interface BlockHeaderFields {
  parentHash?: Hex | null
  sha3Uncles?: Hex | null
  miner?: Address | null
  stateRoot?: Hex | null
  transactionsRoot?: Hex | null
  receiptsRoot?: Hex | null
  logsBloom?: Hex | null
  difficulty?: bigint | null
  number?: bigint | null
  gasLimit?: bigint | null
  gasUsed?: bigint | null
  timestamp?: bigint | null
  extraData?: Hex | string | null
  mixHash?: Hex | null
  nonce?: Hex | null
  baseFeePerGas?: bigint | null
}

/** Clique seal 长度：r(32) + s(32) + v(1) = 65 字节 = 130 hex 字符 */
const SEAL_BYTES = 65
const SEAL_HEX = SEAL_BYTES * 2

export interface CliqueSeal {
  /** 去掉 seal 之后的 extraData（vanity + 可选的检查点签名人列表） */
  headerExtraData: Hex
  /** ecrecover 用的签名三分量 */
  signature: { r: Hex; s: Hex; v: bigint }
}

const isHexString = (v: unknown): v is string =>
  typeof v === 'string' && /^0x[0-9a-fA-F]*$/.test(v)

/** 区块头 RLP 需要的是「最小字节帧」的数量编码：0 → 空字节串 */
function quantityHex(value: bigint | number | null | undefined): Hex {
  if (value === null || value === undefined) return '0x'
  const v = BigInt(value)
  if (v === 0n) return '0x'
  const s = v.toString(16)
  return `0x${(s.length % 2 ? '0' + s : s) as Hex}`
}

/**
 * 从 extraData 拆出 seal。
 * 不是 Clique 格式（太短 / 非偶数长度 / 非 hex）时返回 null —— 由调用方决定不展示。
 */
export function splitCliqueSeal(extraData: string | null | undefined): CliqueSeal | null {
  if (!isHexString(extraData)) return null
  const body = extraData.slice(2)
  if (body.length === 0 || body.length % 2 !== 0) return null
  if (body.length <= SEAL_HEX) return null // 只有 seal 甚至更短，没有头内容
  const seal = body.slice(body.length - SEAL_HEX)
  const r = seal.slice(0, 64)
  const s = seal.slice(64, 128)
  // 创世块的 extraData 尾部是 65 字节全零（没有真实签名）。
  // ecrecover 对全零 r/s 也能「算出」一个地址，但那是无意义地址 —— 必须当没有。
  if (/^0+$/.test(r) && /^0+$/.test(s)) return null
  return {
    headerExtraData: `0x${body.slice(0, body.length - SEAL_HEX)}`,
    signature: {
      r: `0x${r}`,
      s: `0x${s}`,
      v: BigInt(parseInt(seal.slice(128, 130), 16)),
    },
  }
}

/**
 * Clique 的 sealHash：`keccak256(rlp(header 去掉 seal))`。
 *
 * 字段顺序严格按 geth `types.Header`：
 *   parentHash, sha3Uncles(=ommersHash), miner(=coinbase), stateRoot, transactionsRoot,
 *   receiptsRoot, logsBloom, difficulty, number, gasLimit, gasUsed, timestamp,
 *   extraData(去 seal), mixHash(=mixDigest), nonce —— 最后是 EIP-1559 的 baseFeePerGas。
 *
 * ⚠️ 有 baseFeePerGas 的区块**必须**带上这个字段，否则哈希对不上、恢复出来是随机地址。
 * viem 的 getBlock 只在链/区块真有该字段时才给，所以用「有没有」判断即可。
 */
export function cliqueSealHash(header: BlockHeaderFields): Hex | null {
  const seal = splitCliqueSeal(header.extraData ?? undefined)
  if (!seal) return null
  const fields: string[] = [
    (header.parentHash ?? '0x') as string,
    (header.sha3Uncles ?? '0x') as string,
    (header.miner ?? '0x') as string,
    (header.stateRoot ?? '0x') as string,
    (header.transactionsRoot ?? '0x') as string,
    (header.receiptsRoot ?? '0x') as string,
    (header.logsBloom ?? '0x') as string,
    quantityHex(header.difficulty),
    quantityHex(header.number),
    quantityHex(header.gasLimit),
    quantityHex(header.gasUsed),
    quantityHex(header.timestamp),
    seal.headerExtraData,
    (header.mixHash ?? '0x') as string,
    (header.nonce ?? '0x') as string,
  ]
  if (header.baseFeePerGas !== null && header.baseFeePerGas !== undefined) {
    fields.push(quantityHex(header.baseFeePerGas))
  }
  try {
    return keccak256(toRlp(fields as Hex[]))
  } catch {
    return null
  }
}

/**
 * 恢复区块签块者。
 *
 * 非 Clique 块（extraData 无 seal）、字段缺失、签名不合法一律返回 null ——
 * **不抛异常**：区块页宁可少一行信息，也不能因为一个签名字段把整页打挂。
 */
export async function recoverBlockSigner(header: BlockHeaderFields): Promise<Address | null> {
  const seal = splitCliqueSeal(header.extraData ?? undefined)
  if (!seal) return null
  const hash = cliqueSealHash(header)
  if (!hash) return null
  try {
    const addr = await recoverAddress({ hash, signature: seal.signature })
    return getAddress(addr)
  } catch {
    return null
  }
}

/** 地址前两个字节（4 个 hex），如 0x85db5D64… → "85db" */
export function signerShortBytes(address: string | null | undefined): string {
  if (!isHexString(address)) return ''
  const body = address.slice(2)
  if (body.length < 4) return ''
  return body.slice(0, 4).toLowerCase()
}

/** 展示串：「85db（教链）」；无 owner 时只给 "85db"；地址非法给空串 */
export function signerBadge(address: string | null | undefined, owner: string | null | undefined): string {
  const short = signerShortBytes(address)
  if (!short) return ''
  const name = (owner ?? '').trim()
  return name ? `${short}（${name}）` : short
}

/** 把 hex 字符串切成字节并校验长度（供测试与边界判断复用） */
export function hexByteLength(value: string | null | undefined): number {
  if (!isHexString(value)) return 0
  return hexToBytes(value as Hex).length
}
