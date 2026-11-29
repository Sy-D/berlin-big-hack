import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { openDatabase } from '../server/database.js';
import { createAuth } from '../server/auth.js';
import { createApp } from '../server/app.js';

test('SpareKey production office setup and one-use worker invitation', async () => {
  const db = openDatabase({ DB_PATH: ':memory:' });
  let server;
  try {
    const auth = await createAuth(db, { NODE_ENV: 'production', SPAREKEY_OFFICE_EMAIL: 'office@sparekey.test', SPAREKEY_SETUP_TOKEN: 'a'.repeat(48) });
    const app = express(); app.use(express.json()); app.use('/api/auth', auth.router);
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    async function post(path, body, cookie) {
      const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
      return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
    }
    assert.equal((await post('/api/auth/email/start', { email: 'office@sparekey.test' })).status, 503);
    const config = await (await fetch(base + '/api/auth/config')).json();
    assert.deepEqual(config, { production: true, officeReady: false }, 'config does not name the account to attack');
    assert.equal((await post('/api/auth/setup', { email: 'office@sparekey.test', handle: 'officesparekey', password: 'secure-password-123', setupToken: 'wrong' })).status, 400);
    const office = await post('/api/auth/setup', { email: 'office@sparekey.test', handle: 'officesparekey', password: 'secure-password-123', setupToken: 'a'.repeat(48) });
    assert.equal(office.status, 200);
    assert.equal((await post('/api/auth/setup', { email: 'office@sparekey.test', handle: 'otheroffice', password: 'secure-password-123', setupToken: 'a'.repeat(48) })).status, 409);
    assert.equal(office.data.user.office, true);
    const invite = await post('/api/auth/invites', {}, office.cookie);
    assert.equal(invite.status, 200);
    const worker = await post('/api/auth/register', { email: 'worker@sparekey.test', handle: 'plumber1', password: 'worker-password-123', inviteCode: invite.data.code });
    assert.equal(worker.status, 200);
    assert.equal((await post('/api/auth/register', { email: 'worker2@sparekey.test', handle: 'plumber2', password: 'worker-password-123', inviteCode: invite.data.code })).status, 403);
    assert.equal((await post('/api/auth/password', { email: 'worker@sparekey.test', password: 'wrong-password' })).status, 401);
    assert.equal((await post('/api/auth/password', { email: 'worker@sparekey.test', password: 'worker-password-123' })).status, 200);
  } finally { if (server) await new Promise((resolve) => server.close(resolve)); db.close(); }
});

async function serve(env) {
  const db = openDatabase({ DB_PATH: ':memory:' });
  const auth = await createAuth(db, env);
  const app = express(); app.use(express.json()); app.use('/api/auth', auth.router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };
  return { post, close: async () => { await new Promise((resolve) => server.close(resolve)); db.close(); } };
}

test('development mode never returns a sign-in code without the explicit opt-in', async () => {
  for (const env of [{}, { NODE_ENV: 'development' }, { NODE_ENV: 'development', ALLOW_INSECURE_DEV_AUTH: 'true' }]) {
    const { post, close } = await serve({ ...env, SPAREKEY_OFFICE_EMAIL: 'office@sparekey.test' });
    try {
      const started = await post('/api/auth/email/start', { email: 'office@sparekey.test' });
      assert.equal(started.status, 503, JSON.stringify(env));
      assert.equal('devCode' in started.data, false);
      assert.equal((await post('/api/auth/email/verify', { email: 'office@sparekey.test', code: '000000' })).status, 503);
    } finally { await close(); }
  }
  const { post, close } = await serve({ ALLOW_INSECURE_DEV_AUTH: '1', HOST: '127.0.0.1', SPAREKEY_OFFICE_EMAIL: 'office@sparekey.test' });
  try {
    const started = await post('/api/auth/email/start', { email: 'office@sparekey.test' });
    assert.match(started.data.devCode, /^\d{6}$/, 'the opt-in on loopback is the laptop demo');
  } finally { await close(); }
});

test('the dev sign-in opt-in refuses to start on a non-loopback host or in production', async () => {
  const db = openDatabase({ DB_PATH: ':memory:' });
  try {
    for (const HOST of ['0.0.0.0', '::', '192.168.1.20', 'example.com', '127.0.0.1.example.com']) {
      await assert.rejects(createAuth(db, { ALLOW_INSECURE_DEV_AUTH: '1', HOST }), /loopback/, HOST);
    }
    await assert.rejects(createAuth(db, { ALLOW_INSECURE_DEV_AUTH: '1', HOST: '127.0.0.1', NODE_ENV: 'production' }), /production/);
    // a serverless host has no bind address to check, so the opt-in is refused there outright
    await assert.rejects(createApp({ DB_PATH: ':memory:', ALLOW_INSECURE_DEV_AUTH: '1' }, { serverless: true, openDatabase }), /serverless/);
  } finally { db.close(); }
});

async function jsonRequest(base, path, { method = 'POST', body, cookie } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const res = await fetch(base + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

test('production startup revokes passwordless staff sessions and unused invites while preserving guest sessions', async () => {
  const db = openDatabase({ DB_PATH: ':memory:' });
  let server;
  try {
    const devAuth = await createAuth(db, {
      ALLOW_INSECURE_DEV_AUTH: '1',
      HOST: '127.0.0.1',
      SPAREKEY_OFFICE_EMAIL: 'office@sparekey.test',
    });
    const devApp = express();
    devApp.use(express.json());
    devApp.use('/api/auth', devAuth.router);
    const devServer = devApp.listen(0, '127.0.0.1');
    await new Promise((resolve) => devServer.once('listening', resolve));
    const devBase = `http://127.0.0.1:${devServer.address().port}`;
    let oldOfficeCookie;
    let oldInviteCode;
    let guestCookie;
    try {
      const started = await jsonRequest(devBase, '/api/auth/email/start', { body: { email: 'office@sparekey.test' } });
      const verified = await jsonRequest(devBase, '/api/auth/email/verify', {
        body: { email: 'office@sparekey.test', code: started.data.devCode, handle: 'oldoffice' },
      });
      assert.equal(verified.status, 200);
      oldOfficeCookie = verified.cookie;
      const invite = await jsonRequest(devBase, '/api/auth/invites', { body: {}, cookie: oldOfficeCookie });
      assert.equal(invite.status, 200);
      oldInviteCode = invite.data.code;
      const guestStart = await jsonRequest(devBase, '/api/auth/email/start', { body: { email: 'guest1@guest.sparekey.invalid' } });
      const guestVerify = await jsonRequest(devBase, '/api/auth/email/verify', {
        body: { email: 'guest1@guest.sparekey.invalid', code: guestStart.data.devCode, handle: 'guest_one' },
      });
      assert.equal(guestVerify.status, 200);
      guestCookie = guestVerify.cookie;
    } finally {
      await new Promise((resolve) => devServer.close(resolve));
    }

    const prodAuth = await createAuth(db, {
      NODE_ENV: 'production',
      SPAREKEY_OFFICE_EMAIL: 'office@sparekey.test',
      SPAREKEY_SETUP_TOKEN: 'a'.repeat(48),
    });
    const prodApp = express();
    prodApp.use(express.json());
    prodApp.use('/api/auth', prodAuth.router);
    server = prodApp.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;

    const config = await jsonRequest(base, '/api/auth/config', { method: 'GET' });
    assert.deepEqual(config.data, { production: true, officeReady: false });

    const oldMe = await jsonRequest(base, '/api/auth/me', { method: 'GET', cookie: oldOfficeCookie });
    assert.equal(oldMe.data.user, null);

    const oldRegister = await jsonRequest(base, '/api/auth/register', {
      body: { email: 'worker@sparekey.test', handle: 'plumber1', password: 'worker-password-123', inviteCode: oldInviteCode },
    });
    assert.equal(oldRegister.status, 403);

    const setup = await jsonRequest(base, '/api/auth/setup', {
      body: { email: 'office@sparekey.test', handle: 'officesparekey', password: 'secure-password-123', setupToken: 'a'.repeat(48) },
    });
    assert.equal(setup.status, 200);
    assert.equal(setup.data.user.office, true);
    assert.equal(setup.data.user.handle, 'officesparekey');

    const guestMe = await jsonRequest(base, '/api/auth/me', { method: 'GET', cookie: guestCookie });
    assert.equal(guestMe.data.user?.email, 'guest1@guest.sparekey.invalid');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    db.close();
  }
});
