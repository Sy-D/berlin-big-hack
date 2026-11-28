import { z } from "zod";

export const caseReferenceSchema = z.strictObject({ caseId: z.uuid() });

export type CaseReference = z.infer<typeof caseReferenceSchema>;
