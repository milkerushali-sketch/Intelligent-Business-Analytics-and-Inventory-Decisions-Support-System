import assert from 'node:assert/strict';
import test from 'node:test';
import { errorHandler } from '../src/middleware/error-handler.js';

function responseRecorder(headersSent = false) {
  return {
    headersSent,
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('database connection errors return a classified service-unavailable response', () => {
  const res = responseRecorder();
  errorHandler(
    Object.assign(new Error('private database connection detail'), {
      code: 'ECONNREFUSED',
    }),
    { method: 'GET', path: '/api/products' },
    res,
    () => assert.fail('Unexpected error forwarding'),
  );

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'DATABASE_UNAVAILABLE');
  assert.equal(res.body.message.includes('private'), false);
});

test('missing database schema is reported without exposing SQL details', () => {
  const res = responseRecorder();
  errorHandler(
    Object.assign(new Error('private SQL statement'), { code: '42P01' }),
    { method: 'GET', path: '/api/analytics/overview' },
    res,
    () => assert.fail('Unexpected error forwarding'),
  );

  assert.equal(res.statusCode, 500);
  assert.equal(res.body.code, 'DATABASE_SCHEMA_MISMATCH');
  assert.equal(res.body.message.includes('private'), false);
});

test('unexpected errors are returned as a safe generic server failure', () => {
  const res = responseRecorder();
  errorHandler(
    new Error('private exception details'),
    { method: 'GET', path: '/api/auth/me' },
    res,
    () => assert.fail('Unexpected error forwarding'),
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    code: 'INTERNAL_SERVER_ERROR',
    message: 'Internal server error.',
  });
});
