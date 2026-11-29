import express from 'express';
import { adoptLegacyDatabaseFile, renameLegacyTables } from './legacy-names.js';
import helmet from 'helmet';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createAuth } from './auth.js';
import { createCalls } from './calls.js';
import { createWorkerInterpreter } from './worker-language-model.js';
import { createAutomation } from './automation.js';
import { createBrainBridge } from './brain-bridge.js';
import { createBrainIntake } from './brain-intake.js';
import { createNativeWorkers } from './native-workers.js';
import { createPush } from './push.js';
import { createSpareKeyOps } from './sparekey-ops.js';
import { createSpareKeyPublic } from './sparekey-public.js';
import { finalizeWav } from './gradium-wav.js';

const root = resolve(process.cwd());
export async function createApp(env = process.env, { serverless = false, openDatabase, runAgentTimer = !serverless } = {}) {
if (!openDatabase) throw new Error('SpareKey database adapter is missing.');
if (env.NODE_ENV === 'production' && (!env.SPAREKEY_OFFICE_EMAIL || !env.SPAREKEY_SETUP_TOKEN || !env.PUSH_PUBLIC_KEY || !env.PUSH_PRIVATE_KEY || !env.GRADIUM_API_KEY)) throw new Error('SpareKey production credentials are incomplete.');
if (env.NODE_ENV === 'production' && serverless && (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN)) throw new Error('SpareKey hosted database credentials are incomplete.');
if (!serverless) mkdirSync(resolve(root, 'data'), { recursive: true });
if (!serverless) adoptLegacyDatabaseFile(env, resolve(root, 'data'));
const db = openDatabase(env);
await renameLegacyTables(db);
const app = express();
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '6mb' }));

const auth = await createAuth(db, env);
const hooks = {};
const ops = await createSpareKeyOps(db, auth, env, hooks);
const nativeWorkers = await createNativeWorkers(db, auth, env, hooks);
const apiBase = String(env.GRADIUM_API_BASE || 'https://api.gradium.ai/api').replace(/\/+$/, '');
const key = String(env.GRADIUM_API_KEY || '').trim();
const gradium = {
  enabled: Boolean(key),
  async synthesizeWav({ text }) {
    const response = await fetch(`${apiBase}/speech/tts`, {
      method: 'POST', headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice_id: env.GRADIUM_VOICE_ID || 'Bla6SbVMczYnOhfK', model_name: 'default', output_format: 'wav', only_audio: true }),
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw Object.assign(new Error('Voice reply is unavailable.'), { status: 502 });
    const wav = Buffer.from(await response.arrayBuffer());
    try { return { buffer: finalizeWav(wav), contentType: 'audio/wav' }; }
    catch { throw Object.assign(new Error('Voice reply is unavailable.'), { status: 502 }); }
  },
  async transcribeAudioBuffer({ audioBase64, language = 'en' }) {
    const audio = Buffer.from(audioBase64, 'base64');
    if (!audio.length || audio.length > 4 * 1024 * 1024) throw Object.assign(new Error('Recording is empty or too large.'), { status: 400 });
    const url = new URL(`${apiBase}/speech/asr`);
    url.searchParams.set('model', 'default'); url.searchParams.set('input_format', 'wav');
    if (language !== 'auto') url.searchParams.set('json_config', JSON.stringify({ language }));
    const response = await fetch(url, { method: 'POST', headers: { 'x-api-key': key, 'Content-Type': 'audio/wav' }, body: audio, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw Object.assign(new Error('Voice transcription is unavailable.'), { status: 502 });
    const parts = [];
    for (const line of (await response.text()).split(/\r?\n/)) {
      try { const message = JSON.parse(line); if (message.type === 'text' && message.text) parts.push(message.text.trim()); }
      catch { /* Ignore non-JSON streaming lines. */ }
    }
    return { text: parts.join(' ').trim() };
  }
};

const push = await createPush(db, auth, env);
const publicAgent = await createSpareKeyPublic(db, gradium, env, hooks, push);
const calls = await createCalls(db, auth, push, { timezone: env.SPAREKEY_PROPERTY_TZ, interpretWorker: createWorkerInterpreter(env) });
const automation = await createAutomation(db, calls, { intervalMs: runAgentTimer ? 10000 : 0, timezone: env.SPAREKEY_PROPERTY_TZ });
calls.setAutomation(automation);
const bridge = await createBrainBridge(db, auth, calls, push, env);
Object.assign(hooks, { enqueue: automation.enqueue, jobs: automation.jobs, guestFeedback: automation.guestFeedback, brainIntake: await createBrainIntake(db, env) });

app.use('/api/auth', auth.router);
app.use('/api', push.router);
app.use('/api', calls.router);
app.use('/api', bridge.router);
app.use('/api/native-workers', nativeWorkers);
app.get('/api/health', async (_req, res, next) => {
  try { await db.prepare('SELECT 1 AS ok').get(); res.json({ ok: true }); }
  catch (error) { next(error); }
});
app.get('/api/status', (_req, res) => res.json({ gradium: { enabled: gradium.enabled } }));
app.use('/api/sparekey', ops);
app.use('/api/sparekey-public', publicAgent);
app.get('/', (_req, res) => res.sendFile(resolve(root, 'public/sparekey-app.html')));
app.get(['/worker', '/sparekey-staff.html'], (_req, res) => res.sendFile(resolve(root, 'public/sparekey-staff.html')));
app.get('/operator-login', (_req, res) => res.sendFile(resolve(root, 'public/sparekey-office-login.html')));
// Guest portal: the Poppy app at / and the guest call app at /guest (invite links, calls, voice messages).
app.get(['/guest', '/sparekey-guest.html'], (_req, res) => res.sendFile(resolve(root, 'public/sparekey-guest.html')));
app.get('/sparekey.html', auth.requireUser, auth.requireOffice, (_req, res) => {
  res.sendFile(resolve(root, 'public/sparekey.html'));
});
// Saved stress tests of the case brain (Stress lab tab of the office console): office account only, like the console.
function officeOnly(req, res, next) {
  if (!env.SPAREKEY_OFFICE_EMAIL || req.user.email !== env.SPAREKEY_OFFICE_EMAIL.trim().toLowerCase()) return res.status(403).send('Office access is limited to the configured account.');
  next();
}
app.use('/stress', auth.requireUser, officeOnly);
app.use(express.static(resolve(root, 'public'), { index: false }));
app.use((error, _req, res, _next) => {
  console.error('SpareKey request failed:', error.message);
  res.status(error.status || 500).json({ error: error.status ? error.message : 'SpareKey could not complete this request.' });
});

return { app, automation, db };
}
