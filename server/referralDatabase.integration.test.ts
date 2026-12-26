import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool, type PoolClient } from 'pg'

const testDatabaseUrl = process.env.OMEGA_TEST_DATABASE_URL
let testPool: Pool | undefined

async function withTransaction(run: (client: PoolClient) => Promise<void>) {
  if (!testPool) throw new Error('The referral test database is not configured.')
  const client = await testPool.connect()
  await client.query('BEGIN')
  try {
    await run(client)
  } finally {
    try {
      await client.query('ROLLBACK')
    } finally {
      client.release()
    }
  }
}

async function insertUser(client: PoolClient, id: string, referralCode: string | null = null, email = `${id}@example.test`) {
  await client.query(
    `INSERT INTO "user"(id, name, email, "emailVerified", "referralCode")
     VALUES ($1, 'Referral test', $2, true, $3)`,
    [id, email, referralCode],
  )
}

async function expectConstraintViolation(
  client: PoolClient,
  savepoint: 'self_referral' | 'duplicate_registration' | 'duplicate_referral' | 'audit_mutation',
  code: string,
  attempt: () => Promise<unknown>,
) {
  await client.query(`SAVEPOINT ${savepoint}`)
  let error: unknown
  try {
    await attempt()
  } catch (caught) {
    error = caught
  }
  await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`)
  expect(error).toMatchObject({ code })
}

describe.skipIf(!testDatabaseUrl)('referral database integration', () => {
  beforeAll(async () => {
    if (!testDatabaseUrl) return
    testPool = new Pool({ connectionString: testDatabaseUrl, max: 1 })
    const database = await testPool.query(
      `SELECT current_database() AS name,
          to_regclass('public.referral_relationships') AS referrals,
          to_regclass('public.referral_reward_claims') AS reward_claims,
          to_regclass('public.referral_reward_audit') AS reward_audit`,
    )
    if (!database.rows[0].name.toLowerCase().endsWith('_test')) {
      throw new Error('OMEGA_TEST_DATABASE_URL must point to a database whose name ends in _test.')
    }
    if (!database.rows[0].referrals || !database.rows[0].reward_claims || !database.rows[0].reward_audit) {
      throw new Error('Apply the Omega referral and reward migrations to the test database first.')
    }
  })

  afterAll(async () => {
    await testPool?.end()
  })

  it('generates unique referral codes and attributes a new account to its referrer', async () => {
    await withTransaction(async (client) => {
      const referrerId = randomUUID()
      const secondReferrerId = randomUUID()
      const referredId = randomUUID()
      await insertUser(client, referrerId)
      await insertUser(client, secondReferrerId)

      const profiles = await client.query(
        `SELECT id, referral_code FROM profiles WHERE id = ANY($1::text[]) ORDER BY id`,
        [[referrerId, secondReferrerId]],
      )
      expect(profiles.rows).toHaveLength(2)
      expect(profiles.rows[0].referral_code).toMatch(/^OE[A-F0-9]{10}$/)
      expect(profiles.rows[0].referral_code).not.toBe(profiles.rows[1].referral_code)

      const referralCode = profiles.rows.find((profile) => profile.id === referrerId)?.referral_code
      if (typeof referralCode !== 'string') throw new Error('The generated referral code was not found.')
      await insertUser(client, referredId, referralCode)

      const relationship = await client.query(
        `SELECT referrer_user_id, referred_user_id
         FROM referral_relationships WHERE referred_user_id = $1`,
        [referredId],
      )
      expect(relationship.rows).toEqual([{
        referrer_user_id: referrerId,
        referred_user_id: referredId,
      }])
      const beforeReview = await client.query(
        `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'qualified')::int AS qualified
         FROM referral_relationships WHERE referrer_user_id = $1`,
        [referrerId],
      )
      expect(beforeReview.rows[0]).toEqual({ total: 1, qualified: 0 })
      await client.query(
        `UPDATE referral_relationships SET status = 'qualified', qualified_at = now()
         WHERE referred_user_id = $1`,
        [referredId],
      )
      const afterReview = await client.query(
        `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'qualified')::int AS qualified
         FROM referral_relationships WHERE referrer_user_id = $1`,
        [referrerId],
      )
      expect(afterReview.rows[0]).toEqual({ total: 1, qualified: 1 })
    })
  })

  it('keeps reward audit events append-only', async () => {
    await withTransaction(async (client) => {
      const userId = randomUUID()
      await insertUser(client, userId)
      const claim = await client.query(
        `INSERT INTO referral_reward_claims(user_id, reward_key)
         VALUES ($1, 'rolex') RETURNING id`,
        [userId],
      )
      const audit = await client.query(
        `INSERT INTO referral_reward_audit(claim_id, actor_user_id, target_user_id, action)
         VALUES ($1, $2, $2, 'claim_requested') RETURNING id`,
        [claim.rows[0].id, userId],
      )
      await expectConstraintViolation(client, 'audit_mutation', 'P0001', () => client.query(
        `UPDATE referral_reward_audit SET reason = 'changed' WHERE id = $1`,
        [audit.rows[0].id],
      ))
    })
  })

  it('rejects self-referral and duplicate registrations or referral relationships', async () => {
    await withTransaction(async (client) => {
      const referrerId = randomUUID()
      const referredId = randomUUID()
      const referredEmail = `${referredId}@example.test`
      await insertUser(client, referrerId)
      const profile = await client.query('SELECT referral_code FROM profiles WHERE id = $1', [referrerId])
      await insertUser(client, referredId, profile.rows[0].referral_code, referredEmail)

      await expectConstraintViolation(client, 'self_referral', '23514', () => client.query(
        `INSERT INTO referral_relationships(referrer_user_id, referred_user_id) VALUES ($1, $1)`,
        [referrerId],
      ))
      await expectConstraintViolation(client, 'duplicate_registration', '23505', () => insertUser(
        client,
        randomUUID(),
        null,
        referredEmail,
      ))
      await expectConstraintViolation(client, 'duplicate_referral', '23505', () => client.query(
        `INSERT INTO referral_relationships(referrer_user_id, referred_user_id) VALUES ($1, $2)`,
        [referrerId, referredId],
      ))
    })
  })
})
