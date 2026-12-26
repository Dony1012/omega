const DECIMAL_PATTERN = /^(\d+)(?:\.(\d*))?$/

export function decimalToMinorUnits(value: string, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new RangeError('Currency decimal places must be between 0 and 18.')
  }

  const match = DECIMAL_PATTERN.exec(value.trim())
  if (!match) throw new TypeError('Enter a positive decimal amount.')

  const whole = BigInt(match[1])
  const fraction = match[2] ?? ''
  const discarded = fraction.slice(decimals)
  if (/[1-9]/.test(discarded)) {
    throw new RangeError(`Amount supports at most ${decimals} decimal places.`)
  }

  const scale = 10n ** BigInt(decimals)
  const retained = fraction.slice(0, decimals).padEnd(decimals, '0')
  const fractionalUnits = retained ? BigInt(retained) : 0n
  const minorUnits = whole * scale + fractionalUnits
  if (minorUnits <= 0n) throw new RangeError('Amount must be greater than zero.')
  return minorUnits
}

export function minorUnitsToDecimal(value: bigint, decimals: number): string {
  if (value < 0n) throw new RangeError('Minor units cannot be negative.')
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new RangeError('Currency decimal places must be between 0 and 18.')
  }

  const scale = 10n ** BigInt(decimals)
  const whole = value / scale
  if (decimals === 0) return whole.toString()

  const fraction = (value % scale).toString().padStart(decimals, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}

export async function verifyHmacSha512(
  body: Uint8Array,
  secret: string,
  signatureHex: string,
): Promise<boolean> {
  if (!/^[\da-f]{128}$/i.test(signatureHex)) return false

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['verify'],
  )

  const signatureBuffer = new ArrayBuffer(signatureHex.length / 2)
  const signature = new Uint8Array(signatureBuffer)
  for (let index = 0; index < signatureHex.length; index += 2) {
    signature[index / 2] = Number.parseInt(signatureHex.slice(index, index + 2), 16)
  }

  const bodyBuffer = new ArrayBuffer(body.byteLength)
  new Uint8Array(bodyBuffer).set(body)
  return crypto.subtle.verify('HMAC', key, signatureBuffer, bodyBuffer)
}
