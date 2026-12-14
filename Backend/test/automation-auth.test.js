import assert from 'node:assert/strict';
import test from 'node:test';
import { createAutomationAuth } from '../src/middleware/automation-auth.js';

const TOKEN = 'a-test-automation-token-that-is-at-least-32-bytes';

function invokeAuth(middleware, {
  authorization = '',
  query = {},
  body = {},
} = {}) {
  const result = { status: 200, body: null, nextCalled: false };
  const req = {
    query,
    body,
    get(name) {
      return name.toLowerCase() === 'authorization' ? authorization : undefined;
    },
  };
  const res = {
    status(status) {
      result.status = status;
      return this;
    },
    json(body) {
      result.body = body;
      return this;
    },
  };
  middleware(req, res, () => {
    result.nextCalled = true;
    result.businessId = req.businessId;
    result.authorizedBusinessId = req.authorizedBusinessId;
  });
  return result;
}

test('automation auth rejects missing or invalid configuration', () => {
  const missingToken = invokeAuth(createAutomationAuth({
    token: '',
    businessId: '42',
  }), {
    authorization: 'Bearer a-test-automation-token-that-is-at-least-32-bytes',
  });
  const invalidBusiness = invokeAuth(createAutomationAuth({
    token: TOKEN,
    businessId: '0',
  }), {
    authorization: `Bearer ${TOKEN}`,
  });

  assert.equal(missingToken.status, 503);
  assert.equal(missingToken.body.code, 'AUTOMATION_NOT_CONFIGURED');
  assert.equal(invalidBusiness.status, 503);
});

test('automation auth binds the configured credential to one business', () => {
  const middleware = createAutomationAuth({ token: TOKEN, businessId: '42' });
  const authorized = invokeAuth(middleware, {
    authorization: `Bearer ${TOKEN}`,
  });
  const wrongBusiness = invokeAuth(middleware, {
    authorization: `Bearer ${TOKEN}`,
    query: { business_id: '43' },
  });
  const wrongToken = invokeAuth(middleware, {
    authorization: 'Bearer incorrect-automation-token',
  });

  assert.equal(authorized.nextCalled, true);
  assert.equal(authorized.businessId, '42');
  assert.equal(authorized.authorizedBusinessId, '42');
  assert.equal(wrongBusiness.status, 403);
  assert.equal(wrongBusiness.body.code, 'BUSINESS_ACCESS_DENIED');
  assert.equal(wrongToken.status, 401);
});

test('automation auth rejects non-string business scope values', () => {
  const result = invokeAuth(createAutomationAuth({
    token: TOKEN,
    businessId: '42',
  }), {
    authorization: `Bearer ${TOKEN}`,
    body: { business_id: 42 },
  });
  assert.equal(result.status, 403);
});
