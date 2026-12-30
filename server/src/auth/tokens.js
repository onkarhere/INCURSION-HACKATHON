import { createHmac, randomBytes } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { getAuthSecrets } from '../config/env.js'

const { jwtSecret, refreshTokenPepper } = getAuthSecrets()
export const ACCESS_TOKEN_SECONDS = 15 * 60
export const REFRESH_TOKEN_MILLISECONDS = 7 * 24 * 60 * 60 * 1000

export function createRefreshToken() {
  return randomBytes(32).toString('base64url')
}

export function hashRefreshToken(token) {
  return createHmac('sha256', refreshTokenPepper).update(token).digest('hex')
}

export function signAccessToken({ userId, role, sessionId }, options = {}) {
  return jwt.sign(
    { sub: userId, role, sid: sessionId },
    jwtSecret,
    {
      algorithm: 'HS256',
      issuer: 'the-loop',
      audience: 'the-loop-api',
      expiresIn: options.expiresIn ?? ACCESS_TOKEN_SECONDS,
    },
  )
}

export function verifyAccessToken(token) {
  return jwt.verify(token, jwtSecret, {
    algorithms: ['HS256'],
    issuer: 'the-loop',
    audience: 'the-loop-api',
  })
}
