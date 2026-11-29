import { z } from "zod/mini";

// Client for the auth routes in apps/api/src/app.ts and the key-box release in case-routes.ts.
// Every call resolves to a small result instead of throwing, so each screen can show its error
// next to the field that caused it. Nothing here logs: codes and passwords stay out of the console.

export type Channel = "sms" | "whatsapp";
/** `none` is a missing or expired session. */
export type SessionState = "none" | "mfa_pending" | "enroll_required" | "full";

const failure = z.object({ error: z.string(), attemptsLeft: z.optional(z.number()) });

function request(path: string, init: RequestInit) {
  // A network failure reads like any other failed request; the screens show one message for both.
  return fetch(path, { credentials: "same-origin", ...init }).catch(() => null);
}

function post(path: string, body: string, guestToken?: string) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (guestToken) headers.set("Authorization", `Bearer ${guestToken}`);
  return request(path, { method: "POST", headers, body });
}

async function read<T>(response: Response, schema: z.ZodMiniType<T>) {
  const parsed = schema.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

/** A 401 with `invalid_factor` is a wrong code. Any other 401 or a 403 means the session is gone. */
async function refusal(response: Response) {
  if (response.status === 401) {
    const body = await read(response, failure);
    if (body?.error === "invalid_factor") return "invalid";
    if (body?.error === "expired") return "code_expired";
    return "signed_out";
  }
  return response.status === 403 ? "signed_out" : "failed";
}

export interface StaffAuth {
  session(): Promise<SessionState>;
  login(
    email: string,
    password: string,
  ): Promise<"mfa_pending" | "enroll_required" | "invalid" | "limited" | "failed">;
  verify(
    method: "totp" | "backup",
    code: string,
  ): Promise<"full" | "invalid" | "signed_out" | "failed">;
  stageSetup(): Promise<{ totpURI: string } | "signed_out" | "failed">;
  confirmSetup(
    code: string,
  ): Promise<{ backupCodes: string[] } | "invalid" | "signed_out" | "failed">;
  logout(): Promise<void>;
}

const sessionBody = z.object({ state: z.enum(["mfa_pending", "enroll_required", "full"]) });
const stagedSetup = z.object({ totpURI: z.url() });
const confirmedSetup = z.object({ backupCodes: z.array(z.string()) });

export const staffAuth: StaffAuth = {
  async session() {
    const response = await request("/auth/session", {});
    if (!response?.ok) return "none";
    return (await read(response, sessionBody))?.state ?? "none";
  },
  async login(email, password) {
    const response = await post("/auth/login", JSON.stringify({ email, password }));
    if (!response) return "failed";
    // 422 is an email or password the server will not even look up, so it reads as a mismatch.
    if (response.status === 401 || response.status === 422) return "invalid";
    if (response.status === 429) return "limited";
    const state = response.ok ? (await read(response, sessionBody))?.state : undefined;
    return state === "mfa_pending" || state === "enroll_required" ? state : "failed";
  },
  async verify(method, code) {
    const response = await post(`/auth/verify/${method}`, JSON.stringify({ code }));
    if (!response) return "failed";
    if (response.ok) return "full";
    const reason = await refusal(response);
    return reason === "code_expired" ? "failed" : reason;
  },
  async stageSetup() {
    const response = await post("/auth/setup/totp", "{}");
    if (!response) return "failed";
    if (response.ok) return (await read(response, stagedSetup)) ?? "failed";
    return (await refusal(response)) === "signed_out" ? "signed_out" : "failed";
  },
  async confirmSetup(code) {
    const response = await post("/auth/setup/totp/confirm", JSON.stringify({ code }));
    if (!response) return "failed";
    if (response.ok) return (await read(response, confirmedSetup)) ?? "failed";
    const reason = await refusal(response);
    return reason === "code_expired" ? "failed" : reason;
  },
  async logout() {
    await post("/auth/logout", "{}");
  },
};

export type KeyBoxRelease =
  | { keyBoxCode: string; expiresInSeconds: number }
  // `unavailable`: the job is closed, not assigned to this technician, or the unit has no key box.
  | "invalid"
  | "signed_out"
  | "unavailable"
  | "failed";
/** Asks for the key-box code with a fresh authenticator code. */
export type ReleaseKeyBox = (code: string) => Promise<KeyBoxRelease>;

const released = z.object({ keyBoxCode: z.string(), expiresInSeconds: z.number() });

export function releaseKeyBox(ticketId: string, unitId: string): ReleaseKeyBox {
  return async (code) => {
    const response = await post(
      `/api/tech/tickets/${encodeURIComponent(ticketId)}/key-box`,
      JSON.stringify({ unitId, code }),
    );
    if (!response) return "failed";
    if (response.ok) return (await read(response, released)) ?? "failed";
    if (response.status === 401)
      return (await refusal(response)) === "invalid" ? "invalid" : "signed_out";
    return [403, 404, 409].includes(response.status) ? "unavailable" : "failed";
  };
}

export interface GuestStepUp {
  /** The masked booked phone and the channel the reservation prefers. Null when the link is no longer valid. */
  destination(): Promise<{ phoneHint: string; channel: Channel } | "failed" | null>;
  /** `busy`: an earlier code is still active. `limited`: the daily cap is reached. */
  start(channel: Channel): Promise<{ id: string } | "busy" | "limited" | "failed">;
  check(
    id: string,
    code: string,
  ): Promise<
    | { keyBoxCode: string }
    // Without `attemptsLeft` the challenge is closed and a new code is needed.
    | { attemptsLeft: number }
    | "closed"
    | "unavailable"
    | "failed"
  >;
  cancel(id: string): Promise<boolean>;
}

const destination = z.object({ phoneHint: z.string(), channel: z.enum(["sms", "whatsapp"]) });
const started = z.object({ id: z.string() });
const keyBox = z.object({ keyBoxCode: z.string() });

/** Guest calls carry the reservation link token as a bearer token, never a cookie. */
export function guestStepUp(token: string): GuestStepUp {
  return {
    async destination() {
      const response = await request("/guest/step-up", {
        headers: { Authorization: `Bearer ${token}` },
      });
      // Only a refused token means the link is no good. A network failure or a server error
      // must not tell a guest with a valid link that it expired.
      if (response?.status === 401 || response?.status === 404) return null;
      return (response?.ok ? await read(response, destination) : null) ?? "failed";
    },
    async start(channel) {
      const response = await post("/guest/step-up/start", JSON.stringify({ channel }), token);
      if (!response) return "failed";
      if (response.ok) return (await read(response, started)) ?? "failed";
      if (response.status === 409) return "busy";
      return response.status === 429 ? "limited" : "failed";
    },
    async check(id, code) {
      const response = await post("/guest/verify/key-box", JSON.stringify({ id, code }), token);
      if (!response) return "failed";
      if (response.ok) return (await read(response, keyBox)) ?? "failed";
      if (response.status === 404) return "unavailable";
      if (response.status !== 401) return "failed";
      const body = await read(response, failure);
      if (body?.error === "invalid_factor" && body.attemptsLeft) {
        return { attemptsLeft: body.attemptsLeft };
      }
      return body?.error === "invalid_factor" || body?.error === "expired" ? "closed" : "failed";
    },
    async cancel(id) {
      const response = await post("/guest/step-up/cancel", JSON.stringify({ id }), token);
      return response?.status === 204;
    },
  };
}
