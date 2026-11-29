import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequestHandler } from '../server/app.mjs';
import { setup, profile } from './fixtures.mjs';

function mockResponse() {
  const res = new EventEmitter();
  res.headers = new Map();
  res.statusCode = 200;
  res.headersSent = false;
  res.writableEnded = false;
  res.destroyed = false;
  res.body = '';
  res.setHeader = (name, value) => {
    res.headers.set(name.toLowerCase(), value);
  };
  res.writeHead = (status, headers = {}) => {
    res.statusCode = status;
    for (const [k, v] of Object.entries(headers)) {
      res.setHeader(k, v);
    }
    res.headersSent = true;
  };
  res.end = (chunk) => {
    if (chunk !== undefined) res.body += String(chunk);
    res.writableEnded = true;
    res.emit('finish');
  };
  return res;
}

test('Vercel adapter handles /api/status, /api/health, and /api/session without SQLite when VERCEL=1', async t => {
  const prevVercel = process.env.VERCEL;
  const prevDbUrl = process.env.SUPABASE_DB_URL;
  process.env.VERCEL = '1';
  delete process.env.SUPABASE_DB_URL;
  t.after(() => {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevDbUrl === undefined) delete process.env.SUPABASE_DB_URL;
    else process.env.SUPABASE_DB_URL = prevDbUrl;
  });

  const { default: handler } = await import(`../api/[...path].mjs?v=${Date.now()}`);

  const statusReq = { method: 'GET', url: '/api/status', headers: { host: 'language-tutor-black-three.vercel.app', 'x-forwarded-proto': 'https' } };
  const statusRes = mockResponse();
  await handler(statusReq, statusRes);
  assert.equal(statusRes.statusCode, 200);
  const statusJson = JSON.parse(statusRes.body);
  assert.equal(statusJson.persistence, 'unconfigured');
  assert.ok(Array.isArray(statusJson.languages) && statusJson.languages.length > 0);
  assert.ok(Array.isArray(statusJson.agents) && statusJson.agents.length > 0);
  assert.ok(Array.isArray(statusJson.tools) && statusJson.tools.length > 0);

  const healthReq = { method: 'GET', url: '/api/health', headers: { host: 'language-tutor-black-three.vercel.app', 'x-forwarded-proto': 'https' } };
  const healthRes = mockResponse();
  await handler(healthReq, healthRes);
  assert.equal(healthRes.statusCode, 503);
  const healthJson = JSON.parse(healthRes.body);
  assert.equal(healthJson.ok, false);
  assert.equal(healthJson.persistence, 'unconfigured');
  assert.equal(healthJson.error.code, 'DATABASE_UNAVAILABLE');

  const sessionReq = { method: 'GET', url: '/api/session', headers: { host: 'language-tutor-black-three.vercel.app', 'x-forwarded-proto': 'https' } };
  const sessionRes = mockResponse();
  await handler(sessionReq, sessionRes);
  assert.equal(sessionRes.statusCode, 200);
  assert.deepEqual(JSON.parse(sessionRes.body), { user: null, profile: null, preferences: null });
});

test('createRequestHandler supports pre-parsed request.body and missing request.socket in serverless runtimes', async t => {
  const env = setup();
  t.after(() => env.repository.close());
  const config = { host: '127.0.0.1', port: 0, origin: 'https://language-tutor-black-three.vercel.app', secureCookie: true };
  const handle = createRequestHandler({ ...env, config });

  const regReq = {
    method: 'POST',
    url: '/api/auth/register',
    headers: {
      host: 'language-tutor-black-three.vercel.app',
      origin: 'https://language-tutor-black-three.vercel.app',
      'x-forwarded-proto': 'https',
      'x-forwarded-for': '203.0.113.10',
      'content-type': 'application/json',
    },
    readableEnded: true,
    body: {
      email: 'vercel-user@example.com',
      name: 'Vercel Learner',
      password: 'strong-password-123',
      ...profile,
    },
  };
  const regRes = mockResponse();
  await handle(regReq, regRes);
  assert.equal(regRes.statusCode, 200);
  const regBody = JSON.parse(regRes.body);
  assert.equal(regBody.user.email, 'vercel-user@example.com');
  const cookie = regRes.headers.get('set-cookie').split(';')[0];
  assert.ok(cookie.startsWith('lt_session='));

  const dashReq = {
    method: 'GET',
    url: '/api/dashboard',
    headers: {
      host: 'language-tutor-black-three.vercel.app',
      'x-forwarded-proto': 'https',
      cookie,
    },
  };
  const dashRes = mockResponse();
  await handle(dashReq, dashRes);
  assert.equal(dashRes.statusCode, 200);
  const dashBody = JSON.parse(dashRes.body);
  assert.equal(dashBody.user.email, 'vercel-user@example.com');
  assert.equal(dashBody.profile.language, profile.language);
});
