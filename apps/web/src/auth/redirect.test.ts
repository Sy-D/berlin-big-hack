import { expect, test } from "bun:test";
import { defaultRedirect, safeRedirect } from "./redirect";

const origin = "https://app.sparekey.example";

test("a path on this origin is kept with its query and fragment", () => {
  expect(safeRedirect("/ops", origin)).toBe("/ops");
  expect(safeRedirect("/tech/42?tab=notes#latest", origin)).toBe("/tech/42?tab=notes#latest");
  // An encoded slash stays inside the path, so it cannot name another host.
  expect(safeRedirect("/%2F%2Fevil.example", origin)).toBe("/%2F%2Fevil.example");
});

test.each([
  "https://evil.example/",
  "http://evil.example/ops",
  "//evil.example",
  "//evil.example/ops",
  "/\\evil.example",
  "\\\\evil.example",
  "/\t/evil.example",
  "/\n/evil.example",
  "/.//evil.example",
  "/..//evil.example",
  "javascript:alert(1)",
  "data:text/html,x",
  "evil.example",
  "ops",
  " /ops",
  "",
  `${origin}/ops`,
  `${origin}.evil.example/ops`,
  "https://app.sparekey.example@evil.example/",
])("an open-redirect target is rejected: %j", (target) => {
  expect(safeRedirect(target, origin)).toBe(defaultRedirect);
});

test("a missing target and a loop back to sign-in use the default", () => {
  expect(safeRedirect(undefined, origin)).toBe(defaultRedirect);
  expect(safeRedirect("/sign-in?redirect=/ops", origin)).toBe(defaultRedirect);
});
