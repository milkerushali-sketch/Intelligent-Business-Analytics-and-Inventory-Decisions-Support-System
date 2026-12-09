import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyApiError,
  normalizeApiBaseUrl,
  normalizeApiPath,
} from './api.js'

test('normalizes duplicate API suffixes and path separators', () => {
  assert.equal(
    normalizeApiBaseUrl('https://api.example.test///api//api/'),
    'https://api.example.test/api',
  )
})

test('uses the localhost API only for an unconfigured development build', () => {
  assert.equal(
    normalizeApiBaseUrl('', { development: true }),
    'http://localhost:5000/api',
  )
  assert.equal(normalizeApiBaseUrl('', { production: true }), null)
})

test('rejects unsafe or invalid API origins', () => {
  assert.equal(normalizeApiBaseUrl('not-a-url'), null)
  assert.equal(
    normalizeApiBaseUrl('http://api.example.test', { production: true }),
    null,
  )
  assert.equal(
    normalizeApiBaseUrl('https://user:pass@api.example.test'),
    null,
  )
})

test('removes only an explicit leading duplicate API path segment', () => {
  assert.equal(normalizeApiPath('/api/auth/me'), '/auth/me')
  assert.equal(normalizeApiPath('api/health'), '/health')
  assert.equal(normalizeApiPath('/auth/me'), '/auth/me')
  assert.equal(normalizeApiPath('/api'), '/')
})

test('classifies connection, session, authorization, CSRF, and database failures', () => {
  assert.equal(classifyApiError({ code: 'ERR_NETWORK' }).category, 'network')
  assert.equal(classifyApiError({ code: 'ETIMEDOUT' }).category, 'timeout')
  assert.equal(
    classifyApiError({ response: { status: 401, data: {} } }).category,
    'authentication',
  )
  assert.equal(
    classifyApiError({
      response: { status: 403, data: { code: 'CSRF_TOKEN_INVALID' } },
    }).category,
    'csrf',
  )
  assert.equal(
    classifyApiError({
      response: { status: 503, data: { code: 'DATABASE_SCHEMA_MISMATCH' } },
    }).category,
    'database',
  )
  assert.equal(
    classifyApiError({
      response: { status: 503, data: { code: 'AUTHENTICATION_NOT_CONFIGURED' } },
    }).category,
    'configuration',
  )
})
