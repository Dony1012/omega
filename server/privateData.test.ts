import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  decryptPrivateData, detectDocumentMime, encryptPrivateData, parseEncryptionKey, privateFingerprint, sha256,
} from './privateData.js'

describe('private data security helpers', () => {
  it('encrypts and authenticates identity data', () => {
    const key = randomBytes(32)
    const plaintext = Buffer.from('private identity data')
    const encrypted = encryptPrivateData(plaintext, key)
    expect(encrypted.equals(plaintext)).toBe(false)
    expect(decryptPrivateData(encrypted, key)).toEqual(plaintext)
    encrypted[encrypted.length - 1] ^= 1
    expect(() => decryptPrivateData(encrypted, key)).toThrow()
  })

  it('accepts only 256-bit hex keys and fingerprints identifiers without exposing them', () => {
    const secret = 'a'.repeat(64)
    expect(parseEncryptionKey(secret)?.length).toBe(32)
    expect(parseEncryptionKey('not-a-key')).toBeNull()
    expect(privateFingerprint('203.0.113.1', secret)).not.toContain('203.0.113.1')
    expect(sha256(Buffer.from('document'))).toMatch(/^[a-f\d]{64}$/)
  })

  it('accepts only supported image and PDF signatures', () => {
    expect(detectDocumentMime(Buffer.from([0xff, 0xd8, 0xff, 0x00]))).toBe('image/jpeg')
    expect(detectDocumentMime(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe('image/png')
    expect(detectDocumentMime(Buffer.from('%PDF-1.7'))).toBe('application/pdf')
    expect(detectDocumentMime(Buffer.from('<svg></svg>'))).toBeNull()
  })
})
