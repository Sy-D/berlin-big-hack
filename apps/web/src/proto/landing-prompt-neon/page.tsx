import { BorderBeam } from "border-beam";
import { cn } from "cn";
import { DistortionWave, type DistortionWaveHandle } from "distortion-waves";
import { ArrowUp, Mic, MicOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMicrophone, VoiceBeam } from "voice-glow";
import { Button } from "@/components/ui/button";
import { matchResolutionPlan, type ResolutionPlan, SUGGESTION_PROMPTS } from "./scenarios";
import styles from "./landing.module.css";

type LandingVariant = "calm" | "product";
type FlowStage = "triage" | "dispatch" | "confirm";
type GuestConfirmation = "pending" | "yes" | "no";

interface SubmittedCase {
  readonly prompt: string;
  readonly plan: ResolutionPlan;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function LandingPromptNeonPage() {
  const [variant, setVariant] = useState<LandingVariant>("calm");
  const [draft, setDraft] = useState("");
  const [isMultiline, setIsMultiline] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedCase | null>(null);
  const [stage, setStage] = useState<FlowStage>("triage");
  const [confirmation, setConfirmation] = useState<GuestConfirmation>("pending");

  const waveRef = useRef<DistortionWaveHandle | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const mic = useMicrophone();
  const isVoiceLive = mic.state === "live" && mic.stream !== null;
  const theme = variant === "calm" ? "light" : "dark";

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) {
      return;
    }
    el.rows = 1;
    const lineCount = Math.min(5, Math.max(1, Math.ceil(el.scrollHeight / 30)));
    el.rows = lineCount;
    setIsMultiline(lineCount > 1 || draft.includes("\n") || draft.length > 52);
  }, [draft]);

  function triggerWaveFromInputBottom() {
    if (prefersReducedMotion()) {
      return;
    }
    const wave = waveRef.current;
    const form = formRef.current;
    if (!wave || !form || !wave.element) {
      return;
    }
    const waveRect = wave.element.getBoundingClientRect();
    const formRect = form.getBoundingClientRect();
    const source = {
      x: formRect.left - waveRect.left,
      y: formRect.bottom - waveRect.top - 4,
      w: formRect.width,
      h: 4,
    };
    wave.play({ source });
  }

  function submitProblem(rawText: string) {
    const cleaned = rawText.trim();
    if (!cleaned) {
      return;
    }
    triggerWaveFromInputBottom();
    setSubmitted({
      prompt: cleaned,
      plan: matchResolutionPlan(cleaned),
    });
    setStage("triage");
    setConfirmation("pending");
  }

  function handleFormSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitProblem(draft);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitProblem(draft);
    }
  }

  function handleMicToggle() {
    if (mic.state === "live" || mic.state === "requesting") {
      mic.stop();
      return;
    }
    void mic.start();
  }

  function handleChipSelect(prompt: string) {
    setDraft(prompt);
    submitProblem(prompt);
  }

  function handleReset() {
    setSubmitted(null);
    setStage("triage");
    setConfirmation("pending");
    setDraft("");
    textareaRef.current?.focus();
  }

  return (
    <DistortionWave
      ref={waveRef}
      type="vertical"
      waveStyle={{ travel: 0.96, amplitude: 18, lensWidth: 120 }}
      className={cn(styles.waveRoot)}
    >
      <div
        className={styles.page}
        data-variant={variant}
        data-submitted={submitted ? "true" : "false"}
      >
        <header className={styles.topBar}>
          <div className={styles.brandGroup}>
            <span className={styles.brandName}>Spare Key</span>
            <span className={styles.brandContext}>Berlin short-stay operations</span>
          </div>

          <div className={styles.variantPicker} role="group" aria-label="Landing direction">
            <Button
              type="button"
              variant="ghost"
              className={cn(styles.variantButton)}
              data-active={variant === "calm"}
              aria-pressed={variant === "calm"}
              onPress={() => setVariant("calm")}
            >
              Calm
            </Button>
            <Button
              type="button"
              variant="ghost"
              className={cn(styles.variantButton)}
              data-active={variant === "product"}
              aria-pressed={variant === "product"}
              onPress={() => setVariant("product")}
            >
              Product
            </Button>
          </div>
        </header>

        <main className={styles.main}>
          <div className={styles.heroHeader}>
            {variant === "product" ? (
              <div className={styles.telemetryPill}>
                <span className={styles.liveDot} aria-hidden="true" />
                <span>Berlin Mitte portfolio online, 3 technicians on shift</span>
              </div>
            ) : null}

            <h1 className={styles.heading}>
              {variant === "calm"
                ? "Hi, what needs fixing in your apartment?"
                : "What needs fixing in your apartment?"}
            </h1>
            <p className={styles.subtitle}>
              Spare Key turns your message into a playbook ticket and stays on it until you confirm
              it&apos;s fixed.
            </p>
          </div>

          <div className={styles.promptStage}>
            <BorderBeam
              size="md"
              colorVariant={variant === "calm" ? "ocean" : "colorful"}
              strength={variant === "calm" ? 0.55 : 0.78}
              theme={theme}
              active={!isVoiceLive}
              className={cn(styles.beamWrapper)}
              data-multiline={isMultiline ? "true" : "false"}
            >
              <VoiceBeam
                stream={mic.stream}
                theme={theme}
                type="default"
                className={cn(styles.voiceWrapper)}
              >
                <form
                  ref={formRef}
                  onSubmit={handleFormSubmit}
                  className={styles.promptForm}
                  data-multiline={isMultiline ? "true" : "false"}
                >
                  <textarea
                    ref={textareaRef}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={handleKeyDown}
                    rows={1}
                    aria-label="Describe the apartment problem"
                    placeholder="e.g. The shower in unit 4 has been cold since last night"
                    className={styles.textarea}
                  />

                  <div className={styles.actions}>
                    <Button
                      type="button"
                      variant="ghost"
                      aria-label={isVoiceLive ? "Stop voice input" : "Start voice input"}
                      aria-pressed={isVoiceLive}
                      data-live={isVoiceLive ? "true" : "false"}
                      className={`${styles.iconButton} ${styles.micButton}`}
                      onPress={handleMicToggle}
                    >
                      {isVoiceLive ? <MicOff size={18} /> : <Mic size={18} />}
                    </Button>

                    <Button
                      type="submit"
                      variant="ghost"
                      aria-label="Send problem"
                      isDisabled={draft.trim().length === 0}
                      className={`${styles.iconButton} ${styles.sendButton}`}
                    >
                      <ArrowUp size={20} />
                    </Button>
                  </div>
                </form>
              </VoiceBeam>
            </BorderBeam>

            {mic.state !== "idle" ? (
              <p className={styles.voiceStatus} role="status">
                {mic.state === "live"
                  ? "Microphone listening. Speak the apartment issue or type above."
                  : mic.state === "requesting"
                    ? "Requesting microphone access..."
                    : "Microphone unavailable in this browser session."}
              </p>
            ) : null}
          </div>

          {!submitted ? (
            <div className={styles.chips} aria-label="Example guest reports">
              {SUGGESTION_PROMPTS.map((prompt) => (
                <Button
                  key={prompt}
                  type="button"
                  variant="ghost"
                  className={cn(styles.chip)}
                  onPress={() => handleChipSelect(prompt)}
                >
                  {prompt}
                </Button>
              ))}
            </div>
          ) : (
            <section
              className={styles.results}
              aria-label="Spare Key resolution"
              data-testid="resolution-results"
            >
              <article className={styles.resultCard}>
                <div className={styles.cardHeader}>
                  <span className={styles.roleTag}>Guest report &amp; AI triage</span>
                  <span className={styles.metaText}>{submitted.plan.unitLabel}</span>
                </div>

                <p className={styles.quoteBlock}>{submitted.prompt}</p>

                <h2 className={styles.cardTitle}>{submitted.plan.category}</h2>
                <p className={styles.cardBody}>{submitted.plan.summary}</p>

                <dl className={styles.detailList}>
                  <div className={styles.detailItem}>
                    <dt>Selected playbook step</dt>
                    <dd>{submitted.plan.playbookStep}</dd>
                  </div>
                  <div className={styles.detailItem}>
                    <dt>Urgency</dt>
                    <dd>{submitted.plan.urgency}</dd>
                  </div>
                </dl>

                {variant === "product" ? (
                  <div className={styles.productMetaRow}>
                    <span>{submitted.plan.triageReasoning}</span>
                  </div>
                ) : null}

                {stage === "triage" ? (
                  <div className={styles.stageControls}>
                    <Button
                      type="button"
                      variant="ghost"
                      className={cn(styles.primaryAction)}
                      onPress={() => setStage("dispatch")}
                    >
                      Dispatch technician &amp; release key-box code
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className={cn(styles.secondaryAction)}
                      onPress={handleReset}
                    >
                      New report
                    </Button>
                  </div>
                ) : null}
              </article>

              {stage === "dispatch" || stage === "confirm" ? (
                <article className={styles.resultCard}>
                  <div className={styles.cardHeader}>
                    <span className={styles.roleTag}>Technician dispatch</span>
                    <span className={styles.metaText}>{submitted.plan.etaLabel}</span>
                  </div>

                  <h2 className={styles.cardTitle}>
                    {submitted.plan.technicianName} accepted the job
                  </h2>
                  <p className={styles.cardBody}>{submitted.plan.operatorNote}</p>

                  <dl className={styles.detailList}>
                    <div className={styles.detailItem}>
                      <dt>Trade</dt>
                      <dd>{submitted.plan.technicianTrade}</dd>
                    </div>
                    <div className={styles.detailItem}>
                      <dt>One-time key-box code</dt>
                      <dd>
                        <span className={styles.keyboxBadge}>{submitted.plan.keyboxCode}</span>
                      </dd>
                    </div>
                    <div className={styles.detailItem}>
                      <dt>Key-box location</dt>
                      <dd>{submitted.plan.keyboxLocation}</dd>
                    </div>
                  </dl>

                  {stage === "dispatch" ? (
                    <div className={styles.stageControls}>
                      <Button
                        type="button"
                        variant="ghost"
                        className={cn(styles.primaryAction)}
                        onPress={() => setStage("confirm")}
                      >
                        Technician finished, ask guest to confirm
                      </Button>
                    </div>
                  ) : null}
                </article>
              ) : null}

              {stage === "confirm" ? (
                <article className={styles.resultCard}>
                  <div className={styles.cardHeader}>
                    <span className={confirmation === "yes" ? styles.statusTag : styles.roleTag}>
                      {confirmation === "yes"
                        ? "Fixed & confirmed"
                        : confirmation === "no"
                          ? "Reopened"
                          : "Guest confirmation"}
                    </span>
                    <span className={styles.metaText}>
                      {confirmation === "yes" ? "Operator log closed" : "Waiting on guest check"}
                    </span>
                  </div>

                  <h2 className={styles.cardTitle}>
                    {confirmation === "yes"
                      ? "Confirmed fixed"
                      : confirmation === "no"
                        ? "Technician notified"
                        : submitted.plan.confirmQuestion}
                  </h2>
                  <p className={styles.cardBody}>
                    {confirmation === "yes"
                      ? submitted.plan.confirmedSummary
                      : confirmation === "no"
                        ? submitted.plan.escalatedSummary
                        : "Let us know if everything is working so we can close the ticket and rotate the key-box code."}
                  </p>

                  {confirmation === "pending" ? (
                    <div className={styles.stageControls}>
                      <Button
                        type="button"
                        variant="ghost"
                        className={cn(styles.primaryAction)}
                        onPress={() => setConfirmation("yes")}
                      >
                        {submitted.plan.confirmYesLabel}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className={cn(styles.secondaryAction)}
                        onPress={() => setConfirmation("no")}
                      >
                        {submitted.plan.confirmNoLabel}
                      </Button>
                    </div>
                  ) : (
                    <div className={styles.stageControls}>
                      <Button
                        type="button"
                        variant="ghost"
                        className={cn(styles.secondaryAction)}
                        onPress={handleReset}
                      >
                        Report another issue
                      </Button>
                    </div>
                  )}
                </article>
              ) : null}
            </section>
          )}
        </main>
      </div>
    </DistortionWave>
  );
}
