import { z } from "zod";
import type { CaseState } from "./case.js";

const fields = z.enum(["appointmentTime", "nextUpdateTime"]);
const placeholder = /\{\{(\w+)\}\}/g;

export const guestTemplateSchema = z
  .string()
  .trim()
  .min(1)
  .max(2_000)
  .refine(
    (template) =>
      !/[{}]/.test(template.replaceAll(placeholder, "")) &&
      [...template.matchAll(placeholder)].every((match) => fields.safeParse(match[1]).success),
    "Use only the supported guest fact placeholders",
  );

export function containsForbiddenText(text: string, neverSay: readonly string[]): boolean {
  const normalized = text.normalize("NFKC").toLowerCase();
  return neverSay.some((phrase) => normalized.includes(phrase.normalize("NFKC").toLowerCase()));
}

type Bindings = { template: string; facts: CaseState["guestFacts"]; neverSay: readonly string[] };

export function renderGuestText({ template, facts, neverSay }: Bindings): string | undefined {
  const rendered = template.replaceAll(placeholder, (token: string, key: string) => {
    const field = fields.safeParse(key);
    return field.success ? (facts[field.data] ?? token) : token;
  });
  return /[{}]/.test(rendered) || containsForbiddenText(rendered, neverSay) ? undefined : rendered;
}
