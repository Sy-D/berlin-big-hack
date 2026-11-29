import { createClickHouseCaseEventWriter, createGradiumVoiceAdapter } from "@sparekey/integrations";
import { reservationAccess } from "./reservations";
import { startCaseTimers } from "./case-timer";
import { connect } from "@sparekey/db";
import { configSchema } from "./config";
import { createApp } from "./app";
import { vonage } from "./verify";
import { voiceServer } from "./voice";
import { withStaticSite } from "./static-site";
const config = configSchema.parse(process.env);
const db = connect(config.DATABASE_URL);

function analytics() {
  if (!process.env.CLICKHOUSE_URL) return undefined;
  try {
    return createClickHouseCaseEventWriter();
  } catch {
    console.info(JSON.stringify({ event: "clickhouse.configuration", status: "error" }));
  }
}
const caseEventWriter = analytics();
if (import.meta.main) {
  startCaseTimers(db, caseEventWriter);
  process.once("SIGTERM", async () => {
    try {
      await caseEventWriter?.close();
    } catch {
      console.info(JSON.stringify({ event: "clickhouse.close", status: "error" }));
      process.exitCode = 1;
    }
    process.exit();
  });
}

const voice =
  process.env.GRADIUM_API_KEY === undefined
    ? undefined
    : createGradiumVoiceAdapter(process.env, () => {});

const server = withStaticSite(
  voiceServer(
    createApp({
      ...(voice && { voice }),
      db,
      caseEventWriter,
      origin: config.AUTH_ORIGIN,
      secret: config.AUTH_SECRET,
      edgeHeader: config.EDGE_IP_HEADER,
      countries: config.SMS_COUNTRIES.split(","),
      limits: {
        account: config.SMS_ACCOUNT_CAP,
        destination: config.SMS_DESTINATION_CAP,
        ip: config.SMS_IP_CAP,
        global: config.SMS_GLOBAL_CAP,
      },
      provider: vonage(config.VONAGE_APPLICATION_ID, config.VONAGE_PRIVATE_KEY),
      guest: reservationAccess(db, config.DEMO_KEY_BOX_CODE),
      staff2faMockCode: config.STAFF_2FA_MOCK_CODE,
    }),
  ),
  // The release image sets WEB_ROOT to the built web app; development serves it with Vite.
  process.env.WEB_ROOT,
);
export default { ...server, hostname: config.API_HOST };
