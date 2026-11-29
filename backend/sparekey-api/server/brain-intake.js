// Guest reports from the SpareKey app go to the case brain, and its progress comes back under the guest's ticket.
//
// app   → POST /api/public/cases {propertyCode, guestName, problem}   (sparekey-public.js)
// here  → POST {BRAIN_URL}/api/intake {property_code, guest_name, text}  in the background, shared token
// brain → {matched, case_id, answer}; the brain finds the stay by listing reference and first name
// app   → POST /api/public/cases/lookup   → here: GET {BRAIN_URL}/api/intake/{case_id}, new milestones become
//         guest updates (audience 'guest'), so the app shows them as live progress and chat bubbles.
//
// The brain's text is already leak-filtered for guests; it is stored as plain text and the app escapes it.
import { randomUUID } from 'node:crypto';

const CASE_ID = /^case-[\w-]{1,35}$/;
const SYNC_EVERY_MS = 4000;

export async function createBrainIntake(db, env, { fetchImpl = fetch } = {}) {
  await db.exec(`CREATE TABLE IF NOT EXISTS sparekey_brain_cases (
    issue_id TEXT PRIMARY KEY, case_id TEXT, seen TEXT NOT NULL DEFAULT '[]', synced_at INTEGER NOT NULL DEFAULT 0
  );`);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const token = String(env.SPAREKEY_BRAIN_TOKEN || '');
  const brainUrl = String(env.BRAIN_URL || '').replace(/\/+$/, '');
  const enabled = token.length >= 32 && Boolean(brainUrl);
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const update = (issueId, audience, kind, body) =>
    run('INSERT INTO sparekey_updates VALUES (?,?,?,?,?,?)', randomUUID(), issueId, audience, kind, String(body).slice(0, 600), Date.now());
  const log = (event, fields = {}) => console.log(JSON.stringify({ event, ...fields }));

  async function sync(issueId) {
    if (!enabled) return;
    const row = await one('SELECT * FROM sparekey_brain_cases WHERE issue_id=?', issueId);
    if (!row?.case_id || !CASE_ID.test(row.case_id) || Date.now() - row.synced_at < SYNC_EVERY_MS) return;
    await run('UPDATE sparekey_brain_cases SET synced_at=? WHERE issue_id=?', Date.now(), issueId);
    const response = await fetchImpl(`${brainUrl}/api/intake/${row.case_id}`, { headers, signal: AbortSignal.timeout(4000) });
    if (!response.ok) return log('brain_intake.sync_failed', { status: response.status });
    const status = await response.json();
    const seen = new Set(JSON.parse(row.seen || '[]'));
    const fresh = (status.milestones || []).filter((m) => m && typeof m.id === 'string' && !seen.has(m.id));
    for (const m of fresh) {
      await update(issueId, 'guest', 'brain_progress', m.body);
      seen.add(m.id);
    }
    if (fresh.length) await run('UPDATE sparekey_brain_cases SET seen=? WHERE issue_id=?', JSON.stringify([...seen].slice(-200)), issueId);
    if (status.status === 'resolved' || status.status === 'archived') {
      await run("UPDATE sparekey_issues SET state='done',updated_at=? WHERE id=? AND state<>'done'", Date.now(), issueId);
    } else if ((status.jobs || []).length) {
      await run("UPDATE sparekey_issues SET state='progress',updated_at=? WHERE id=? AND state='waiting'", Date.now(), issueId);
    }
    if (fresh.length && status.status !== 'resolved' && status.status !== 'archived') {
      await run('UPDATE sparekey_issues SET updated_at=? WHERE id=?', Date.now(), issueId);
    }
  }

  async function forward(issueId, propertyCode, guestName, problem) {
    if (!enabled) return;
    await run('INSERT OR IGNORE INTO sparekey_brain_cases (issue_id) VALUES (?)', issueId);
    const started = Date.now();
    try {
      const response = await fetchImpl(`${brainUrl}/api/intake`, {
        method: 'POST', headers, signal: AbortSignal.timeout(90000),
        body: JSON.stringify({ property_code: propertyCode, guest_name: guestName, text: problem.slice(0, 1200) })
      });
      if (!response.ok) throw new Error(`brain answered ${response.status}`);
      const result = await response.json();
      if (!result.matched || !CASE_ID.test(String(result.case_id || ''))) {
        await update(issueId, 'office', 'brain_unmatched', `Case brain found no stay for ${propertyCode} and this guest name; the office handles it.`);
        return log('brain_intake.unmatched', { issue_id: issueId, ms: Date.now() - started });
      }
      await run('UPDATE sparekey_brain_cases SET case_id=? WHERE issue_id=?', result.case_id, issueId);
      await update(issueId, 'office', 'brain_case', `Case brain case ${result.case_id} (${result.unit || propertyCode}).`);
      log('brain_intake.forwarded', { issue_id: issueId, case_id: result.case_id, ms: Date.now() - started });
      await sync(issueId);
    } catch (error) {
      await update(issueId, 'office', 'brain_unavailable', 'Case brain was unavailable; the office handles this case.');
      log('brain_intake.failed', { issue_id: issueId, error: error.name || 'Error', ms: Date.now() - started });
    }
  }

  return { enabled, forward, sync: (issueId) => sync(issueId).catch((error) => log('brain_intake.sync_failed', { error: error.name || 'Error' })) };
}
