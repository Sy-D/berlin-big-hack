import type { GuestStepUp, ReleaseKeyBox, StaffAuth } from "./api";

// In-memory stand-ins for the API, used only by the /proto/auth harness so every screen can be
// seen without a server. The accepted code is fixed; secrets and backup codes are made up in the
// browser at run time, so no real-looking credential is stored in the repository.
export const demoCode = "123456";

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 400));

function random(alphabet: string, length: number) {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(length)),
    (byte) => alphabet[byte % alphabet.length],
  ).join("");
}

export const demoStaffAuth: StaffAuth = {
  session: async () => "none",
  async login(_email, password) {
    await pause();
    return password === "wrong"
      ? "invalid"
      : password === "new"
        ? "enroll_required"
        : "mfa_pending";
  },
  async verify(_method, code) {
    await pause();
    return code === demoCode ? "full" : "invalid";
  },
  async stageSetup() {
    await pause();
    const secret = random("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", 32);
    return {
      totpURI: `otpauth://totp/Spare%20Key:demo%40example.test?secret=${secret}&issuer=Spare%20Key`,
    };
  },
  async confirmSetup(code) {
    await pause();
    if (code !== demoCode) return "invalid";
    return {
      backupCodes: Array.from({ length: 10 }, () => random("abcdefghjkmnpqrstuvwxyz23456789", 16)),
    };
  },
  logout: async () => {},
};

export const demoRelease: ReleaseKeyBox = async (code) => {
  await pause();
  return code === demoCode ? { keyBoxCode: "4827", expiresInSeconds: 60 } : "invalid";
};

export function demoGuestStepUp(): GuestStepUp {
  let sent = 0;
  let attemptsLeft = 3;
  return {
    async destination() {
      await pause();
      return { phoneHint: "+49 •••• 789", channel: "sms" };
    },
    async start() {
      await pause();
      attemptsLeft = 3;
      return { id: `demo-${++sent}` };
    },
    async check(_id, code) {
      await pause();
      if (code === demoCode) return { keyBoxCode: "4827" };
      attemptsLeft -= 1;
      return attemptsLeft > 0 ? { attemptsLeft } : "closed";
    },
    cancel: async () => true,
  };
}
