import { createHash } from "node:crypto";
export async function compromised(
  password: string,
  lookup: (url: string, options: RequestInit) => Promise<Response> = fetch,
) {
  const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
  try {
    const response = await lookup("https://api.pwnedpasswords.com/range/" + hash.slice(0, 5), {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) throw new Error("unavailable");
    const lines = (await response.text()).trim().split(/\r?\n/);
    if (!lines.every((line) => /^[0-9A-F]{35}:\d+$/i.test(line))) throw new Error("invalid range");
    return lines.some(
      (line) => line.slice(0, 35).toUpperCase() === hash.slice(5) && Number(line.slice(36)) > 0,
    );
  } catch {
    console.info(JSON.stringify({ event: "auth.password_screen_unavailable" }));
    return false;
  }
}
