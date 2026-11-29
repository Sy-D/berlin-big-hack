import { expect, test } from "bun:test";
import { caseReferenceSchema } from "./index";

test("validates a case reference", () => {
  const reference = { caseId: "44de934b-14db-4408-8764-b2e4dddc381d" };

  expect(caseReferenceSchema.parse(reference)).toEqual(reference);
  expect(caseReferenceSchema.safeParse({ caseId: "invalid" }).success).toBe(false);
});
