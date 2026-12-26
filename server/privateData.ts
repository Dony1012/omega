import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto'

const VERSION = 1
const IV_LENGTH = 12
const TAG_LENGTH = 16

export function parseEncryptionKey(value: string): Buffer | null {
  if (!/^[a-f\d]{64}$/i.test(value)) return null
  return Buffer.from(value, 'hex')
}

export function encryptPrivateData(value: Buffer, key: Buffer): Buffer {
  if (key.length !== 32) throw new Error('Private data encryption requires a 256-bit key.')
  const iv = randomBytes(IV_LENGTH)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(value), cipher.final()])
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ciphertext])
}

export function decryptPrivateData(value: Buffer, key: Buffer): Buffer {
  if (key.length !== 32 || value.length < 1 + IV_LENGTH + TAG_LENGTH || value[0] !== VERSION) {
    throw new Error('Encrypted private data has an invalid format or key.')
  }
  const iv = value.subarray(1, 1 + IV_LENGTH)
  const tag = value.subarray(1 + IV_LENGTH, 1 + IV_LENGTH + TAG_LENGTH)
  const ciphertext = value.subarray(1 + IV_LENGTH + TAG_LENGTH)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

export function privateFingerprint(value: string, key: string): string {
  return createHmac('sha256', key).update(value).digest('hex')
}

export function sha256(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

export function detectDocumentMime(value: Buffer): 'image/jpeg' | 'image/png' | 'application/pdf' | null {
  if (value.length >= 3 && value[0] === 0xff && value[1] === 0xd8 && value[2] === 0xff) return 'image/jpeg'
  if (value.length >= 8 && value.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png'
  if (value.length >= 5 && value.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf'
  return null
}
