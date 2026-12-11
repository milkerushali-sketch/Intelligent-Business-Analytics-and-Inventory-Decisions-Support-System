import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { apiRateLimiter } from '../src/middleware/rate-limit.js';

test('application API rate limit remains enforced before request handlers', async () => {
  const app = express();
  app.use('/api', apiRateLimiter);
  app.get('/api/check', (_req, res) => res.status(200).json({ success: true }));

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();

  try {
    let response;
    for (let request = 0; request < 101; request += 1) {
      response = await fetch(`http://127.0.0.1:${port}/api/check`);
    }

    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), {
      message: 'Too many requests. Please try again later.',
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
