import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { openDatabase } from '../server/database.js';
import { createAuth } from '../server/auth.js';
import { createCalls } from '../server/calls.js';
import { createBrainBridge } from '../server/brain-bridge.js';

const TOKEN = 'b'.repeat(40);
const RSV = 'rsv-03585cf0370c';

test('the brain calls a guest by username without either side seeing the other\'s identifiers', async () => {
  const db = openDatabase({ DB_PATH: ':memory:' });
  let server;
  try {
    const env = { SPAREKEY_BRAIN_TOKEN: TOKEN, BRAIN_URL: 'http://brain.test', ORIGIN: 'http://localhost:3100' };
    const auth = await createAuth(db, env);
    const calls = await createCalls(db, auth);
    const sessions = [];
    const fetcher = async (url, init) => {
      sessions.push({ url, body: JSON.parse(init.body), auth: init.headers.authorization });
      return new Response(JSON.stringify({ ws_url: 'ws://localhost:8000/api/channels/sparekey/ws', grant: 'g'.repeat(40), format: 'pcm_16000' }), { status: 200 });
    };
    const bridge = await createBrainBridge(db, auth, calls, null, env, { fetcher });
    const app = express();
    app.use(express.json());
    app.use('/api', calls.router);
    app.use('/api', bridge.router);
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const send = async (path, body, { cookie, brain, method = 'POST' } = {}) => {
      const r = await fetch(base + path, {
        method,
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(brain ? { authorization: `Bearer ${TOKEN}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
    };

    // only the brain may mint passes and place calls
    assert.equal((await send('/api/brain/passes', { reservationId: RSV })).status, 401);
    const pass = await send('/api/brain/passes', { reservationId: RSV, guestName: 'Sarah' }, { brain: true });
    assert.equal(pass.status, 200);
    const code = new URL(pass.data.link).hash.split('pass=')[1];
    assert.equal(code.length, 32);

    // the guest picks a username: no email, no phone number
    assert.equal((await send('/api/tenant/join', { pass: code })).data.needsHandle, true);
    const joined = await send('/api/tenant/join', { pass: code, handle: 'sunny_guest' });
    assert.equal(joined.status, 200);
    assert.equal(joined.data.user.handle, 'sunny_guest');
    const cookie = joined.cookie;
    assert.equal((await send('/api/tenant/join', { pass: code, handle: 'other' })).status, 403, 'a pass works once');
    assert.equal((await send('/api/tenant/me', undefined, { cookie, method: 'GET' })).data.guest, true);

    // the brain dials the reservation; offline guests are refused, online ones ring
    const dial = { reservationId: RSV, grant: 'x'.repeat(40), wsUrl: 'ws://localhost:8000/api/channels/sparekey/ws', opening: 'Hi Sarah, SpareKey here.' };
    assert.equal((await send('/api/brain/calls', dial, { brain: true })).status, 409, 'no open app and no push');
    await send('/api/events?after=0', undefined, { cookie, method: 'GET' });  // the app polls: presence
    const rang = await send('/api/brain/calls', dial, { brain: true });
    assert.equal(rang.status, 200, JSON.stringify(rang.data));
    assert.equal(JSON.stringify(rang.data).includes('sunny_guest'), false, 'the brain never learns the username');
    assert.equal((await send('/api/brain/calls', dial, { brain: true })).status, 409, 'one call at a time');

    const events = await send('/api/events?after=0', undefined, { cookie, method: 'GET' });
    const ring = events.data.events.find((e) => e.type === 'call' && e.call.purpose === 'brain');
    assert.equal(ring.call.direction, 'incoming');
    assert.equal(ring.call.handle, 'sparekey');

    // media is only handed out after accepting, and only once
    assert.equal((await send(`/api/tenant/calls/${ring.call.id}/media`, undefined, { cookie, method: 'GET' })).status, 409);
    assert.equal((await send('/api/signal', { type: 'accept', callId: ring.call.id }, { cookie })).status, 200);
    const media = await send(`/api/tenant/calls/${ring.call.id}/media`, undefined, { cookie, method: 'GET' });
    assert.deepEqual([media.data.wsUrl, media.data.grant], [dial.wsUrl, dial.grant]);
    assert.equal((await send(`/api/tenant/calls/${ring.call.id}/media`, undefined, { cookie, method: 'GET' })).status, 410);
    assert.equal((await send('/api/signal', { type: 'end', callId: ring.call.id }, { cookie })).status, 200);

    // the guest calls in: the brain only gets the reservation, authenticated by the shared token
    const inbound = await send('/api/tenant/call', {}, { cookie });
    assert.equal(inbound.status, 200);
    assert.deepEqual(sessions[0].body, { reservation_id: RSV });
    assert.equal(sessions[0].auth, `Bearer ${TOKEN}`);
    assert.equal(inbound.data.grant.length, 40);

    // a recorded voice message from the brain reaches the guest's app, and only theirs
    const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(40)]).toString('base64');
    const vm = { reservationId: RSV, text: 'Your technician comes today at 11:30.', audio: wav, seconds: 3 };
    assert.equal((await send('/api/brain/messages', vm)).status, 401, 'only the brain sends messages');
    assert.equal((await send('/api/brain/messages', { ...vm, audio: 'bm90IGEgd2F2' }, { brain: true })).status, 400, 'audio must be a WAV');
    const sent = await send('/api/brain/messages', vm, { brain: true });
    assert.equal(sent.status, 200);
    const feed = await send('/api/events?after=0', undefined, { cookie, method: 'GET' });
    assert.ok(feed.data.events.some((e) => e.type === 'voice-message' && e.message.id === sent.data.messageId));
    const list = await send('/api/tenant/messages', undefined, { cookie, method: 'GET' });
    assert.deepEqual(list.data.messages.map((m) => [m.text, m.heard]), [[vm.text, false]]);
    const audio = await fetch(`${base}/api/tenant/messages/${sent.data.messageId}/audio`, { headers: { cookie } });
    assert.equal(audio.headers.get('content-type'), 'audio/wav');
    assert.equal((await audio.arrayBuffer()).byteLength, 52);
    assert.equal((await fetch(`${base}/api/tenant/messages/${sent.data.messageId}/audio`)).status, 401);
  } finally {
    server?.close();
    db.close();
  }
});

test('two parallel joins with one pass create exactly one guest session', async () => {
  const db = openDatabase({ DB_PATH: ':memory:' });
  let server;
  try {
    const env = { SPAREKEY_BRAIN_TOKEN: TOKEN, ORIGIN: 'http://localhost:3100' };
    const auth = await createAuth(db, env);
    // every query waits a few milliseconds, like a hosted libsql database, so parallel requests interleave
    const later = (query) => async (...args) => { await new Promise((resolve) => setTimeout(resolve, 3)); return query(...args); };
    const remote = { ...db, prepare: (sql) => { const statement = db.prepare(sql); return { get: later(statement.get), all: later(statement.all), run: later(statement.run) }; } };
    const bridge = await createBrainBridge(remote, auth, await createCalls(db, auth), null, env);
    const app = express();
    app.use(express.json());
    app.use('/api', bridge.router);
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const send = async (path, body, headers = {}) => {
      const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.text(), cookie: r.headers.get('set-cookie') };
    };
    const mint = async (reservationId) => new URL(JSON.parse((await send('/api/brain/passes', { reservationId }, { authorization: `Bearer ${TOKEN}` })).body).link).hash.split('pass=')[1];
    const sessions = async () => (await db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).n;
    const race = async (code) => {
      const results = await Promise.all(['racer_one', 'racer_two', 'racer_three', 'racer_four']
        .map((handle) => send('/api/tenant/join', { pass: code, handle })));
      const outcome = results.map((r) => [r.status, Boolean(r.cookie)]).sort();
      assert.deepEqual(outcome, [[200, true], [403, false], [403, false], [403, false]], results.map((r) => r.body).join('\n'));
    };

    // a returning guest: a fresh pass for a stay that already has an account signs in to that account, once
    assert.equal((await send('/api/tenant/join', { pass: await mint(RSV), handle: 'first_guest' })).status, 200);
    await race(await mint(RSV));
    assert.equal(await sessions(), 2);
    // a new guest: one account, one session
    await race(await mint('rsv-0000aaaa1111'));
    assert.equal(await sessions(), 3);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sparekey_tenants').get()).n, 2);
  } finally {
    server?.close();
    db.close();
  }
});

test('a taken username does not use up the pass, and join attempts per pass are throttled', async () => {
  const db = openDatabase({ DB_PATH: ':memory:' });
  let server;
  try {
    const env = { SPAREKEY_BRAIN_TOKEN: TOKEN, ORIGIN: 'http://localhost:3100' };
    const auth = await createAuth(db, env);
    const bridge = await createBrainBridge(db, auth, await createCalls(db, auth), null, env);
    const app = express();
    app.use(express.json());
    app.use('/api', bridge.router);
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const send = async (path, body, headers = {}) => {
      const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
      return { status: r.status, data: await r.json() };
    };
    await db.prepare('INSERT INTO users (id,email,handle) VALUES (?,?,?)').run('taken', 'taken@sparekey.test', 'taken_name');
    const mint = async () => new URL((await send('/api/brain/passes', { reservationId: RSV }, { authorization: `Bearer ${TOKEN}` })).data.link).hash.split('pass=')[1];

    const code = await mint();
    assert.equal((await send('/api/tenant/join', { pass: code, handle: 'taken_name' })).status, 409);
    assert.equal((await send('/api/tenant/join', { pass: code, handle: 'free_name' })).status, 200, 'the rolled-back claim leaves the pass usable');

    const guessed = 'z'.repeat(32);
    const statuses = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await send('/api/tenant/join', { pass: guessed, handle: 'guesser' })).status);
    assert.deepEqual(statuses, [...Array(10).fill(403), 429], 'ten attempts per pass, then 429');
  } finally {
    server?.close();
    db.close();
  }
});
