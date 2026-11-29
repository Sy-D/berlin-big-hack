import { describe, expect, test } from "bun:test";
import { isAllowedBrainProxyRequest } from "./vite.config.ts";

describe("isAllowedBrainProxyRequest", () => {
  test("allows same-origin GET caretaker routes and event stream", () => {
    expect(isAllowedBrainProxyRequest("GET", "/brain/api/hausmeister", "same-origin")).toBe(true);
    expect(
      isAllowedBrainProxyRequest("GET", "/brain/api/hausmeister/statuses", "same-origin"),
    ).toBe(true);
    expect(
      isAllowedBrainProxyRequest(
        "GET",
        "/brain/api/hausmeister/tickets?hausmeister=hm-1",
        "same-origin",
      ),
    ).toBe(true);
    expect(
      isAllowedBrainProxyRequest(
        "GET",
        "/brain/api/hausmeister/tickets/hmt-0123456789",
        "same-origin",
      ),
    ).toBe(true);
    expect(
      isAllowedBrainProxyRequest("GET", "/brain/api/stream?after=999999999999", "same-origin"),
    ).toBe(true);
    expect(isAllowedBrainProxyRequest("GET", "/brain/api/hausmeister/tickets", undefined)).toBe(
      true,
    );
  });

  test("allows same-origin POST caretaker ticket actions", () => {
    expect(
      isAllowedBrainProxyRequest("POST", "/brain/api/hausmeister/tickets", "same-origin"),
    ).toBe(true);
    expect(
      isAllowedBrainProxyRequest(
        "POST",
        "/brain/api/hausmeister/tickets/hmt-0123456789/status",
        "same-origin",
      ),
    ).toBe(true);
    expect(
      isAllowedBrainProxyRequest(
        "POST",
        "/brain/api/hausmeister/tickets/hmt-abcdef0123/update",
        "same-origin",
      ),
    ).toBe(true);
    expect(
      isAllowedBrainProxyRequest(
        "POST",
        "/brain/api/hausmeister/tickets/hmt-abcdef0123/reassign",
        "same-origin",
      ),
    ).toBe(true);
  });

  test("rejects disallowed routes, methods, and cross-site requests", () => {
    expect(isAllowedBrainProxyRequest("POST", "/brain/api/reset", "same-origin")).toBe(false);
    expect(isAllowedBrainProxyRequest("POST", "/brain/api/reset", undefined)).toBe(false);
    expect(
      isAllowedBrainProxyRequest(
        "POST",
        "/brain/api/hausmeister/tickets/hmt-0123456789/status",
        "cross-site",
      ),
    ).toBe(false);
    expect(isAllowedBrainProxyRequest("GET", "/brain/api/hausmeister/tickets", "cross-site")).toBe(
      false,
    );
    expect(
      isAllowedBrainProxyRequest(
        "DELETE",
        "/brain/api/hausmeister/tickets/hmt-0123456789",
        "same-origin",
      ),
    ).toBe(false);
    expect(
      isAllowedBrainProxyRequest(
        "POST",
        "/brain/api/hausmeister/tickets/not-a-ticket/status",
        "same-origin",
      ),
    ).toBe(false);
  });
});
