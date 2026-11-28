import { createTransport } from "nodemailer";
import { z } from "zod";

const smtpConfig = z.object({
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65_535),
  SMTP_FROM: z.email(),
});

const messageSchema = z.object({
  to: z.email(),
  subject: z.string().min(1),
  text: z.string().min(1),
});

export interface MailTransport {
  send(message: z.infer<typeof messageSchema>): Promise<void>;
}

export function createSmtpMailTransport(env = process.env): MailTransport {
  const { SMTP_HOST: host, SMTP_PORT: port, SMTP_FROM: from } = smtpConfig.parse(env);
  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: host !== "127.0.0.1" && host !== "localhost",
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 5000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  return {
    async send(message) {
      await transport.sendMail({ ...messageSchema.parse(message), from });
    },
  };
}
