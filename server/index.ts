import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node'
import { auth } from './auth.js'
import { pool } from './db/pool.js'
import { areMigrationsReady, registerApi, setMigrationsReady } from './api.js'
import { environment, isBackendConfigured } from './env.js'
import { privateFingerprint } from './privateData.js'
import { stripSessionCredentials } from './security.js'

async function startServer() {
  if (!Number.isInteger(environment.port) || environment.port < 1 || environment.port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.')
  }
  const app = express()
  if (pool) {
    try {
      await pool.query('SELECT 1')
      const migration = await pool.query(
        `SELECT count(*)::int AS applied FROM schema_migrations
         WHERE version IN ('0001_render_backend.sql', '0002_stage6_security_compliance.sql', '0003_stage7_launch_controls.sql', '0004_packages_and_referrals.sql')`,
      )
      setMigrationsReady(Number(migration.rows[0].applied) === 4)
    } catch (error) {
      setMigrationsReady(false)
      console.error('Render PostgreSQL is not ready; private APIs remain disabled:', error)
    }
  }
  app.disable('x-powered-by')
  app.set('trust proxy', environment.production ? 1 : false)
  app.use((req, res, next) => {
    const requestId = typeof req.get('x-request-id') === 'string' && req.get('x-request-id')!.length <= 128
      ? req.get('x-request-id')!
      : randomUUID()
    res.setHeader('X-Request-ID', requestId)
    res.on('finish', () => {
      if (req.path.startsWith('/api')) {
        console.info(JSON.stringify({
          event: 'http_request',
          request_id: requestId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
        }))
      }
    })
    next()
  })
  app.use((_req, res, next) => {
    const contentSecurityPolicy = environment.production
      ? "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com"
      : "default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:* ws://127.0.0.1:*; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com"
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Content-Security-Policy', contentSecurityPolicy)
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    if (environment.production) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
    next()
  })
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  if (auth) {
    const authHandler = toNodeHandler(auth)
    const handleAuth = (req: express.Request, res: express.Response) => {
      if (!areMigrationsReady()) {
        res.status(503).json({ message: 'Authentication is unavailable until the PostgreSQL migration has been applied.' })
        return
      }
      if (req.path === '/api/auth/get-session'
        || req.path === '/api/auth/sign-in/email'
        || req.path === '/api/auth/two-factor/verify-totp'
        || req.path === '/api/auth/two-factor/verify-backup-code') {
        const chunks: Buffer[] = []
        const setHeader = res.setHeader.bind(res)
        const end = res.end.bind(res)
        res.setHeader = ((name: string, value: string | number | readonly string[]) => {
          if (name.toLowerCase() === 'content-length') return res
          return setHeader(name, value)
        }) as typeof res.setHeader
        res.setHeader('Cache-Control', 'no-store')
        res.write = ((chunk: string | Uint8Array, encodingOrCallback?: BufferEncoding | ((error?: Error | null) => void), callback?: (error?: Error | null) => void) => {
          if (chunk) {
            const encoding = typeof encodingOrCallback === 'string' ? encodingOrCallback : 'utf8'
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, encoding) : Buffer.from(Array.from(chunk)))
          }
          if (typeof encodingOrCallback === 'function') encodingOrCallback()
          else callback?.()
          return true
        }) as typeof res.write
        res.end = ((chunk?: string | Uint8Array, encodingOrCallback?: BufferEncoding | ((error?: Error | null) => void), callback?: (error?: Error | null) => void) => {
          if (chunk) {
            const encoding = typeof encodingOrCallback === 'string' ? encodingOrCallback : 'utf8'
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, encoding) : Buffer.from(Array.from(chunk)))
          }
          let output = Buffer.concat(chunks)
          try {
            const payload: unknown = JSON.parse(output.toString('utf8'))
            output = Buffer.from(JSON.stringify(stripSessionCredentials(payload)))
          } catch {
            output = Buffer.concat(chunks)
          }
          if (req.path === '/api/auth/sign-in/email' && res.statusCode >= 400 && pool) {
            const ip = req.ip
            const userAgent = req.get('user-agent')
            void pool.query(
              `INSERT INTO auth_security_events(ip_fingerprint, user_agent_fingerprint, event_type, successful)
               VALUES ($1, $2, 'login_failure', false)`,
              [
                ip ? privateFingerprint(ip, environment.betterAuthSecret) : null,
                userAgent ? privateFingerprint(userAgent, environment.betterAuthSecret) : null,
              ],
            ).catch((error: unknown) => console.error('Could not record a failed authentication attempt:', error))
          }
          const endCallback = typeof encodingOrCallback === 'function' ? encodingOrCallback : callback
          return endCallback ? end(output, endCallback) : end(output)
        }) as typeof res.end
      }
      if (req.path === '/api/auth/sign-in/email' && pool && areMigrationsReady()) {
        const ip = req.ip
        const userAgent = req.get('user-agent')
        const ipFingerprint = ip ? privateFingerprint(ip, environment.betterAuthSecret) : null
        const userAgentFingerprint = userAgent
          ? privateFingerprint(userAgent, environment.betterAuthSecret)
          : null
        void pool.query(
          `INSERT INTO auth_security_events(ip_fingerprint, user_agent_fingerprint, event_type, successful)
           VALUES ($1, $2, 'login_attempt', false)`,
          [ipFingerprint, userAgentFingerprint],
        ).catch((error: unknown) => console.error('Could not record an authentication attempt:', error))
      }
      void authHandler(req, res)
    }
    app.all('/api/auth/two-factor/disable', async (req, res, next) => {
      try {
        const session = await auth!.api.getSession({ headers: fromNodeHeaders(req.headers) })
        if (session?.user) {
          const membership = await pool!.query(
            `SELECT 1 FROM admin_memberships WHERE user_id = $1 AND is_active = true`,
            [session.user.id],
          )
          if (membership.rowCount) {
            res.status(403).json({ message: 'Administrator two-factor authentication cannot be disabled from this endpoint.' })
            return
          }
        }
        next()
      } catch (error) {
        next(error)
      }
    }, handleAuth)
    app.all('/api/auth', handleAuth)
    app.all('/api/auth/*path', handleAuth)
  } else {
    const unavailable = (_req: express.Request, res: express.Response) => {
      res.status(503).json({ message: 'Better Auth is unavailable until the server configuration is complete.' })
    }
    app.all('/api/auth', unavailable)
    app.all('/api/auth/*path', unavailable)
  }

  app.use(express.json({ limit: '32kb' }))
  registerApi(app)
  app.use('/api', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.path}` })
  })

  if (environment.production) {
    const webRoot = resolve(fileURLToPath(new URL('../dist/', import.meta.url)))
    app.use(express.static(webRoot, { index: false, maxAge: '1h' }))
    app.get('/{*path}', (_req, res) => res.sendFile(resolve(webRoot, 'index.html')))
  } else {
    const { createServer } = await import('vite')
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' })
    app.use(vite.middlewares)
  }

  app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(`Request failed (${req.method} ${req.path}):`, error)
    if (!res.headersSent) res.status(500).json({ error: 'The request could not be completed. Please try again.' })
  })

  const server = app.listen(environment.port, '0.0.0.0', () => {
    console.info(`Omega Empire listening on 0.0.0.0:${environment.port} (${environment.nodeEnv}).`)
    if (environment.production && !isBackendConfigured()) {
      console.error('Authentication is disabled: configure the Render database, Better Auth settings, application URLs, and SMTP delivery.')
    }
  })
  server.on('close', () => {
    void pool?.end()
  })
}

startServer().catch((error: unknown) => {
  console.error('Omega Empire server failed to start:', error)
  process.exitCode = 1
})
