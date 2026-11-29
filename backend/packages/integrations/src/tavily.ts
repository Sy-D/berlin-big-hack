import type { Fetch } from "@google/genai";
import { createTransport } from "@tavily/core";
import { z } from "zod";
import {
  boundedFetch,
  httpsUrl,
  IntegrationError,
  jsonLogger,
  milliseconds,
  observe,
  parseJson,
  parseResult,
  readConfig,
} from "./transport.js";
import type { Env, IntegrationLogger } from "./transport.js";

const origin = "https://api.tavily.com";
const maxResponseBytes = 128 * 1024;
const configSchema = z.object({
  TAVILY_API_KEY: z.string().min(1).max(256).regex(/^\S+$/u),
  TAVILY_TIMEOUT_MS: milliseconds(4000, 15000),
});

const sourceTitle = z.string().max(500);
const sourceContent = z.string().max(8000);

export const webSourceSchema = z.strictObject({
  trust: z.literal("untrusted"),
  url: httpsUrl,
  title: sourceTitle,
  content: sourceContent,
  publishedAt: z.iso.datetime().nullable(),
});
export type WebSource = z.infer<typeof webSourceSchema>;

const searchResponse = z.object({
  results: z
    .array(
      z.object({
        url: z.url({ protocol: /^https?$/ }).max(2048),
        title: sourceTitle,
        content: sourceContent,
        published_date: z.string().max(100).nullish(),
      }),
    )
    .max(5),
});
const querySchema = z.string().trim().min(1).max(400);

export interface WebLookup {
  search(query: string): Promise<readonly WebSource[]>;
}

export function createTavilyWebLookup(
  env: Env = process.env,
  logger: IntegrationLogger = jsonLogger,
): WebLookup {
  return tavilyWebLookup(readConfig("Tavily", configSchema, env), logger);
}

export function tavilyWebLookup(
  config: z.output<typeof configSchema>,
  logger: IntegrationLogger,
  fetcher?: Fetch,
): WebLookup {
  const guardedFetch = boundedFetch(origin, maxResponseBytes, fetcher);
  return {
    async search(input) {
      const query = querySchema.parse(input);
      return observe({
        event: "tavily.search",
        timeoutMs: config.TAVILY_TIMEOUT_MS,
        logger,
        async run(signal) {
          // The SDK's high-level search method does not expose request cancellation or response limits.
          let responseError: IntegrationError | undefined;
          const transport = createTransport({
            apiKey: config.TAVILY_API_KEY,
            apiBaseURL: origin,
            async adapter(request) {
              try {
                const { url, data, headers } = request;
                if (url !== `${origin}/search`) throw new IntegrationError("upstream_failure");
                const response = await guardedFetch(url, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: String(headers.get("Authorization")),
                    "X-Client-Source": String(headers.get("X-Client-Source")),
                  },
                  body: z.string().parse(data),
                  signal,
                });
                if (!response.ok) throw new IntegrationError("upstream_failure");
                return {
                  config: request,
                  status: response.status,
                  statusText: response.statusText,
                  headers: {},
                  data: parseJson(await response.text()),
                };
              } catch (error) {
                if (error instanceof IntegrationError) responseError = error;
                throw new IntegrationError("upstream_failure");
              }
            },
          });
          const result = await transport
            .post<z.core.util.JSONType>("search", {
              query,
              search_depth: "basic",
              max_results: 5,
              include_published_date: true,
              include_answer: false,
              include_raw_content: false,
            })
            .catch(() => {
              throw responseError ?? new IntegrationError("upstream_failure");
            });
          return parseResult(searchResponse, result).results.flatMap(
            ({ url, title, content, published_date }) => {
              const https = httpsUrl.safeParse(url);
              if (!https.success) return [];
              const timestamp = published_date ? Date.parse(published_date) : NaN;
              return [
                {
                  trust: "untrusted",
                  url: https.data,
                  title,
                  content,
                  publishedAt: Number.isFinite(timestamp)
                    ? new Date(timestamp).toISOString()
                    : null,
                },
              ];
            },
          );
        },
      });
    },
  };
}
