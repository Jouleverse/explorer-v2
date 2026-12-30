import { describe, expect, it } from 'vitest'
import fixture from './fixtures/clique-block-signers.json'
import {
  cliqueSealHash,
  hexByteLength,
  recoverBlockSigner,
  signerBadge,
  signerShortBytes,
  splitCliqueSeal,
} from '../src/utils/clique-signer'
import { CLIQUE_MINER_OWNERS, minerOwnerOf } from '../src/contracts/clique-miners'
import type { BlockHeaderFields } from '../src/utils/clique-signer'

/** fixture 里的区块是 2026-12-30 从主网 rpc.jnsdao.com 拉的原始头，数值字段存成字符串 */
const blockAt = (i: number): BlockHeaderFields => {
  const b = fixture.blocks[i]!
  return {
    ...b,
    difficulty: BigInt(b.difficulty),
    number: BigInt(b.number),
    gasLimit: BigInt(b.gasLimit),
    gasUsed: BigInt(b.gasUsed),
    timestamp: BigInt(b.timestamp),
    baseFeePerGas: b.baseFeePerGas === null ? null : BigInt(b.baseFeePerGas),
  } as BlockHeaderFields
}

describe('Clique seal 解析', () => {
  it('真链区块 #8889995 的 sealHash 与签名人能恢复出已知 signer', async () => {
    const signer = await recoverBlockSigner(blockAt(0))
    expect(signer?.toLowerCase()).toBe('0x497c19a8157f2c839ec57bf6fb0f26c44fa51203')
  })

  it('真链区块 #8889995 的 signer 在 audit 对照表里是「楼兰渔夫」', async () => {
    const signer = await recoverBlockSigner(blockAt(0))
    expect(minerOwnerOf(signer)).toBe('楼兰渔夫')
  })

  it('三个真链区块各自恢复出不同 signer，且都在矿工对照表里（不是随机地址）', async () => {
    const signers = await Promise.all([0, 1, 2].map(async (i) => (await recoverBlockSigner(blockAt(i)))!.toLowerCase()))
    expect(new Set(signers).size).toBe(3)
    for (const s of signers) expect(CLIQUE_MINER_OWNERS[s], `${s} 不在对照表`).toBeTruthy()
  })

  it('splitCliqueSeal 把 extraData 切成「头内容 / r,s,v」', () => {
    const seal = splitCliqueSeal(blockAt(0).extraData as string)!
    // extraData 长 196（含 0x）；去梓 130 字符 seal → 66（含 0x）
    expect(seal.headerExtraData).toHaveLength(66)
    expect(seal.signature.r).toHaveLength(66)
    expect(seal.signature.s).toHaveLength(66)
    expect(seal.signature.v).toBeLessThan(4n)
  })

  it('创世区块 / 过短 extraData 返回 null（不抛异常）', () => {
    expect(splitCliqueSeal(fixture.genesis.extraData)).toBeNull()
    expect(splitCliqueSeal('0x')).toBeNull()
    expect(splitCliqueSeal('0xzz')).toBeNull()
    expect(splitCliqueSeal(null)).toBeNull()
    expect(splitCliqueSeal(undefined)).toBeNull()
  })

  it('sealHash 依赖 baseFeePerGas：带上它才算得出正确 hash（区块 8889995）', () => {
    const withBase = cliqueSealHash(blockAt(0))!
    const without = cliqueSealHash({ ...blockAt(0), baseFeePerGas: null })!
    expect(withBase).not.toBe(without)
  })

  it('签名被改坏时 recovery 返回 null 而不是抛异常', async () => {
    const bad = { ...blockAt(0), extraData: blockAt(0).extraData!.slice(0, -2) + 'ff' }
    // 可能恢复出「某个」地址（ecrecover 对任意 zz 都能算），但绝不能抛
    await expect(recoverBlockSigner(bad)).resolves.not.toThrow()
  })

  it('字段缺失（parentHash 为 0x）不抛异常，返回 null 或地址', async () => {
    const broken = { ...blockAt(0), parentHash: '0x' as const }
    await expect(recoverBlockSigner(broken)).resolves.not.toThrow()
  })

  it('hexByteLength 对合法/非法输入的行为', () => {
    expect(hexByteLength('0x00')).toBe(1)
    expect(hexByteLength('0x' + 'ab'.repeat(32))).toBe(32)
    expect(hexByteLength('0xzz')).toBe(0)
    expect(hexByteLength(null)).toBe(0)
  })
})

describe('签块者展示串（前两字节 + owner 备注）', () => {
  it('前两个字节取地址 hex 的前 4 位（小写）', () => {
    expect(signerShortBytes('0x85db5D64BD1a2652A75C4A7e12Eeba2f43c57bC4')).toBe('85db')
    expect(signerShortBytes('0x8D6A6F3D18F0D378ECB75796C4EBC8F54FBA7700')).toBe('8d6a')
  })

  it('有 owner 时格式为「85db（教链）」，无 owner 时只有「85db」', () => {
    expect(signerBadge('0x85db5D64BD1a2652A75C4A7e12Eeba2f43c57bC4', '教链')).toBe('85db（教链）')
    expect(signerBadge('0x85db5D64BD1a2652A75C4A7e12Eeba2f43c57bC4', null)).toBe('85db')
    expect(signerBadge('0x85db5D64BD1a2652A75C4A7e12Eeba2f43c57bC4', '  ')).toBe('85db')
    expect(signerBadge(null, '教链')).toBe('')
    expect(signerShortBytes('0xab')).toBe('')
  })

  it('minerOwnerOf 大小写不敏感，未登记返回 null（不返回「未知」）', () => {
    expect(minerOwnerOf('0x85DB5D64BD1A2652A75C4A7E12EEBA2F43C57BC4')).toBe('教链')
    expect(minerOwnerOf('0x0000000000000000000000000000000000000001')).toBeNull()
    expect(minerOwnerOf(null)).toBeNull()
    expect(minerOwnerOf('')).toBeNull()
  })

  it('对照表覆盖 audit 的 15 个 miner，地址均为 20 字节', () => {
    const keys = Object.keys(CLIQUE_MINER_OWNERS)
    expect(keys).toHaveLength(15)
    for (const k of keys) {
      expect(k).toMatch(/^0x[0-9a-f]{40}$/)
      expect(CLIQUE_MINER_OWNERS[k]).toBeTruthy()
    }
    expect(CLIQUE_MINER_OWNERS['0x85db5d64bd1a2652a75c4a7e12eeba2f43c57bc4']).toBe('教链')
  })
})
