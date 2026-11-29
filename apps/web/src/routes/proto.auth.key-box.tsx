import { createFileRoute } from "@tanstack/react-router";
import { releaseKeyBox } from "@/auth/api";
import { demoRelease } from "@/auth/demo";
import { KeyBoxStepUp } from "@/auth/key-box-step-up";
import { Lead, StepHeader, StepHeading } from "@/auth/parts";
import { ProtoCard, ProtoPage } from "@/auth/proto-page";
import { z } from "zod/mini";

// `ticket` and `unit` switch the dialog from demo data to the real API; the end-to-end test uses
// them until the technician view mounts the component itself.
const search = z.object({
  ticket: z.catch(z.optional(z.string()), undefined),
  unit: z.catch(z.optional(z.string()), undefined),
});

export const Route = createFileRoute("/proto/auth/key-box")({
  validateSearch: search,
  component: Proto,
});

function Proto() {
  const { ticket, unit } = Route.useSearch();
  return (
    <ProtoPage>
      <ProtoCard>
        <div className="grid justify-items-center gap-5">
          <StepHeader>
            <StepHeading>Unit 4</StepHeading>
            <Lead>The technician's job page shows this button next to the unit.</Lead>
          </StepHeader>
          <KeyBoxStepUp
            unitLabel="Unit 4"
            release={ticket && unit ? releaseKeyBox(ticket, unit) : demoRelease}
          />
        </div>
      </ProtoCard>
    </ProtoPage>
  );
}
