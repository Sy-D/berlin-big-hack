import { z } from "zod/mini";

// Client for the auth routes in backend/api/src/app.ts.
// Every call resolves to a small result instead of throwing, so each screen can show its error
// next to the field that caused it. Nothing here logs: codes and passwords stay out of the console.

/** `none` is a missing or expired session. */
export type SessionState = "none" | "mfa_pending" | "enroll_required" | "full";

const failure = z.object({ error: z.string(), attemptsLeft: z.optional(z.number()) });

function request(path: string, init: RequestInit) {
  // A network failure reads like any other failed request; the screens show one message for both.
  return fetch(path, { credentials: "same-origin", ...init }).catch(() => null);
}

function post(path: string, body: string) {
  const headers = new Headers({ "Content-Type": "application/json" });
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
  sessionDetails(): Promise<{ state: SessionState; methods: string[] }>;
  login(
    email: string,
    password: string,
  ): Promise<
    | { state: "mfa_pending"; methods: string[] }
    | "enroll_required"
    | "invalid"
    | "limited"
    | "failed"
  >;
  startWhatsapp(): Promise<{ to: string } | "limited" | "signed_out" | "failed">;
  verify(
    method: "totp" | "backup" | "whatsapp",
    code: string,
  ): Promise<"full" | "invalid" | "signed_out" | "failed">;
  stageSetup(): Promise<{ totpURI: string } | "signed_out" | "failed">;
  confirmSetup(
    code: string,
  ): Promise<{ backupCodes: string[] } | "invalid" | "signed_out" | "failed">;
  logout(): Promise<void>;
}

const sessionBody = z.object({
  state: z.enum(["mfa_pending", "enroll_required", "full"]),
  methods: z.optional(z.array(z.string())),
});
const whatsappStarted = z.object({
  sent: z.literal(true),
  channel: z.literal("whatsapp"),
  to: z.string(),
});
const stagedSetup = z.object({ totpURI: z.url() });
const confirmedSetup = z.object({ backupCodes: z.array(z.string()) });

export const staffAuth: StaffAuth = {
  async session() {
    return (await staffAuth.sessionDetails()).state;
  },
  async sessionDetails() {
    const response = await request("/auth/session", {});
    if (!response?.ok) return { state: "none", methods: [] };
    const parsed = await read(response, sessionBody);
    return parsed
      ? { state: parsed.state, methods: parsed.methods ?? [] }
      : { state: "none", methods: [] };
  },
  async login(email, password) {
    const response = await post("/auth/login", JSON.stringify({ email, password }));
    if (!response) return "failed";
    // 422 is an email or password the server will not even look up, so it reads as a mismatch.
    if (response.status === 401 || response.status === 422) return "invalid";
    if (response.status === 429) return "limited";
    const parsed = response.ok ? await read(response, sessionBody) : null;
    if (parsed?.state === "mfa_pending") {
      return { state: "mfa_pending", methods: parsed.methods ?? [] };
    }
    return parsed?.state === "enroll_required" ? "enroll_required" : "failed";
  },
  async startWhatsapp() {
    const response = await post("/auth/verify/whatsapp/start", "{}");
    if (!response) return "failed";
    if (response.status === 429) return "limited";
    if (response.ok) {
      const parsed = await read(response, whatsappStarted);
      return parsed ? { to: parsed.to } : "failed";
    }
    return (await refusal(response)) === "signed_out" ? "signed_out" : "failed";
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
