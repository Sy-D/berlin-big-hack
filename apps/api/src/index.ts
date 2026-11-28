import { createGradiumVoiceAdapter } from "@spare-key/integrations";
import { connect } from "@spare-key/db";
import { configSchema } from "./config";
import { createApp } from "./app";
import { vonage } from "./verify";
import { voiceServer } from "./voice";
const config = configSchema.parse(process.env);
const voice =
  process.env.GRADIUM_API_KEY === undefined
    ? undefined
    : createGradiumVoiceAdapter(process.env, () => {});
const server = voiceServer(
  createApp({
    ...(voice && { voice }),
    db: connect(config.DATABASE_URL),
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
    guest: {
      resolve: async () => null,
      keyBox: async () => {
        throw new Error("Reservation store unavailable");
      },
    },
  }),
);
export default { ...server, hostname: config.API_HOST };
