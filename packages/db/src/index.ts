import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
export { schema };
export { and, asc, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
export const connect = (url: string) => drizzle(url, { schema });
export type Database = ReturnType<typeof connect>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
