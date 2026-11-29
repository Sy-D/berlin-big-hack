import type { CaseJob, CaseVisualState, UnitCaseState } from './types.ts';

/** One case as `GET /api/cases` on the case brain returns it (the fields the twin reads). */
export interface LiveCase {
  id: string;
  status: string; // new | triaged | in_progress | needs_human | resolved | archived
  case_type?: string | null;
  scope?: string; // reservation | unit | building
  priority?: string | null; // P1..P4
  owner_team?: string;
  unit_id?: string | null;
  building_id?: string | null;
  pending?: string | null; // needs_human | waiting_guest | waiting_team
  because?: string[];
  replies?: string[];
  jobs?: LiveJob[];
  steps?: { step: string; status?: string }[];
  disruptions?: { job_id?: string; kind?: string }[];
  last_event_at?: string | null;
  last_seq?: number;
}

/** The `job.created` payload the case brain stores on a case. */
export interface LiveJob {
  job_id: string;
  team?: string;
  category?: string;
  title?: string;
  vendor?: string | null;
  eta?: string | null;
  est_cost_eur?: number;
  status?: string; // set to the disruption kind when a vendor drops out
}

export interface BuildingCase {
  caseId: string;
  label: string;
}

const CLOSED = new Set(['resolved', 'archived']);

function priorityOf(value: string | null | undefined): UnitCaseState['priority'] {
  return value === 'P1' || value === 'P2' ? value : 'P3';
}

export function isOpen(live: LiveCase): boolean {
  return !CLOSED.has(live.status);
}

/** The case that should colour a flat: open before closed, then the most recent. */
export function pickCaseForUnit(cases: LiveCase[], unitId: string): LiveCase | undefined {
  return cases
    .filter((c) => c.unit_id === unitId && c.scope !== 'building')
    .sort(
      (a, b) =>
        Number(isOpen(b)) - Number(isOpen(a)) ||
        (b.last_event_at ?? '').localeCompare(a.last_event_at ?? ''),
    )[0];
}

export function visualStateOf(live: LiveCase): CaseVisualState {
  if (!isOpen(live)) return 'green';
  if (live.pending === 'needs_human' || live.status === 'needs_human') return 'red';
  if (live.priority === 'P1') return 'red';
  if (live.pending === 'waiting_guest') return 'blue';
  return 'amber';
}

function statusOf(live: LiveCase): UnitCaseState['status'] {
  if (!isOpen(live)) return 'resolved';
  if (live.pending === 'needs_human' || live.status === 'needs_human') return 'needs_human';
  if (live.status === 'in_progress') return 'in_progress';
  return 'triaged';
}

function jobStatusOf(job: LiveJob, caseOpen: boolean): CaseJob['status'] {
  if (!caseOpen) return 'done';
  if (job.status && ['cancelled', 'sick', 'no_show', 'late'].includes(job.status)) return 'disrupted';
  return job.vendor ? 'on_the_way' : 'pending';
}

function teamLabel(team: string): string {
  return team
    .split('_')
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

export function liveJobs(live: LiveCase): CaseJob[] {
  const open = isOpen(live);
  return (live.jobs ?? []).map((job) => ({
    job_id: job.job_id,
    team: job.team ?? 'ops',
    teamLabel: teamLabel(job.team ?? 'ops'),
    category: job.category ?? 'job',
    title: job.title ?? job.category ?? 'Job',
    vendor: job.vendor ?? 'internal team',
    eta: job.eta ?? '—',
    est_cost_eur: job.est_cost_eur ?? 0,
    status: jobStatusOf(job, open),
  }));
}

function humanize(text: string): string {
  return text.replace(/_/g, ' ');
}

/** Copy one live case onto the flat's replay state. Returns a new object; the replay state is not changed. */
export function applyLiveCase(unit: UnitCaseState, live: LiveCase): UnitCaseState {
  const because = live.because ?? [];
  const blocked = (live.steps ?? []).find((s) => s.status === 'blocked');
  const jobs = liveJobs(live);
  const headline = because[because.length - 1] ?? humanize(live.case_type ?? 'Open case');
  const nextJob = jobs.find((j) => j.status !== 'done');
  const replies = (live.replies ?? []).slice(-3);
  return {
    ...unit,
    caseId: live.id,
    caseType: humanize(live.case_type ?? unit.caseType),
    priority: priorityOf(live.priority),
    status: statusOf(live),
    visualState: visualStateOf(live),
    scope: live.scope === 'building' ? 'building' : 'reservation',
    ownerTeam: live.owner_team ?? unit.ownerTeam,
    headline,
    nextMove: blocked
      ? `Approve ${humanize(blocked.step)}`
      : nextJob
        ? `${nextJob.teamLabel}: ${nextJob.title}`
        : isOpen(live)
          ? 'SpareKey is handling the case'
          : 'Fixed',
    nextMoveActor: blocked ? 'Verwaltung' : nextJob ? nextJob.teamLabel : 'SpareKey',
    nextMoveByWhen: nextJob?.eta ?? '—',
    etaDisplay: nextJob?.eta ?? (isOpen(live) ? 'open' : 'done'),
    pendingLabel: live.pending ? humanize(live.pending) : isOpen(live) ? humanize(live.status) : 'resolved',
    prevented: false,
    preventedReason: undefined,
    proposal: blocked
      ? {
          title: `Approve ${humanize(blocked.step)}`,
          detail: headline,
          whyRef: 'guardrail',
          approved: false,
          alternativeLabel: 'Open in dashboard',
        }
      : undefined,
    jobs,
    evidence: because.slice(-4).map((line, i) => ({
      id: `${live.id}-why-${i}`,
      sourceType: 'playbook',
      sourceLabel: 'Case brain decision',
      timestamp: live.last_event_at ?? '',
      quote: line,
      trust: 'documented',
      unitId: unit.unitId,
    })),
    guestView: {
      ...unit.guestView,
      headline: isOpen(live) ? 'We are on it' : 'Fixed',
      messages: replies.map((text) => ({ who: 'sparekey' as const, text, time: '' })),
    },
    closeChecklist: {
      fixed: !isOpen(live),
      fixedNote: isOpen(live) ? 'open' : 'resolved',
      guestTold: replies.length > 0,
      guestToldNote: replies.length > 0 ? `${replies.length} replies sent` : 'no reply yet',
    },
  };
}

/** Open building-wide cases per building (heating, water, entrance). */
export function buildingCases(cases: LiveCase[]): Record<string, BuildingCase> {
  const out: Record<string, BuildingCase> = {};
  for (const c of cases) {
    if (c.scope === 'building' && c.building_id && isOpen(c) && !out[c.building_id]) {
      const because = c.because ?? [];
      out[c.building_id] = {
        caseId: c.id,
        label: `BUILDING CASE · ${because[because.length - 1] ?? humanize(c.case_type ?? 'open')}`,
      };
    }
  }
  return out;
}
