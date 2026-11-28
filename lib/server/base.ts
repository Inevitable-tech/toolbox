import * as Sentry from "@sentry/nextjs";
import postgres from "postgres";
import { getServerSession, type NextAuthOptions } from "next-auth";
import Google from "next-auth/providers/google";
import { canonicalizeUrl } from "../url-parser";
import { isTrustedOwnerRequest } from "./request-origin";

export function fundedAccount(email?: string | null) {
  const list = process.env.TOOLBOX_ALLOWED_EMAILS;
  return !!list && list.split(",").some(item => !!email && item.trim().toLowerCase() === email.toLowerCase());
}

export const auth: NextAuthOptions = {
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    }),
  ],
  callbacks: {
    async signIn({ user, profile }) {
      return !!user.email && (profile as { email_verified?: boolean })?.email_verified === true;
    },
    async session({ session, token }) {
      if (session.user && token.sub)
        Object.assign(session.user, { id: token.sub });
      return session;
    },
  },
};
export async function user() {
  const current = (await getServerSession(auth))?.user as
    { id: string; name?: string; email?: string; image?: string } | undefined;
  return current?.id ? current : undefined;
}
let client: ReturnType<typeof postgres> | undefined;
export function db() {
  if (!process.env.DATABASE_URL) throw new Fault(503, "Database unavailable");
  return (client ??= postgres(process.env.DATABASE_URL, {
    max: 3,
    prepare: false,
  }));
}
export class Fault extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function handle(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof Fault) || e.status >= 500) {
      Sentry.logger.error("Toolbox API request failed", {
        status: e instanceof Fault ? e.status : 503,
        errorType: e instanceof Error ? e.name : "Unknown",
      });
      Sentry.captureException(e, { tags: { handled: "api" } });
    }
    return json(
      { error: e instanceof Fault ? e.message : "Service unavailable" },
      e instanceof Fault ? e.status : 503,
    );
  }
}
export async function ownerAccount(req: Request) {
  if (!isTrustedOwnerRequest(req)) throw new Fault(403, "Invalid origin");
  const current = await user();
  if (!current) throw new Fault(401, "Sign in required");
  const expected = req.headers.get("X-Toolbox-Account");
  if (expected !== null && expected !== current.id) throw new Fault(409, "Account changed");
  return current;
}
export async function owner(req: Request) {
  return (await ownerAccount(req)).id;
}
export function canonical(input: unknown) {
  if (typeof input !== "string" || input.length > 4000)
    throw new Fault(400, "Invalid URL");
  const parsed = canonicalizeUrl(input);
  if (!parsed.canonicalUrl) throw new Fault(400, "Public URL required");
  return new URL(parsed.canonicalUrl);
}
export function uuid(s: unknown): string {
  if (
    typeof s !== "string" ||
    !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(s)
  )
    throw new Fault(400, "Invalid ID");
  return s;
}
export async function boundedBody(req: Request, limit: number) {
  if (Number(req.headers.get("content-length")) > limit) throw new Fault(413, "Payload too large");
  const reader = req.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Fault(413, "Payload too large");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}
export async function payload(req: Request) {
  const raw = await boundedBody(req, 128000);
  try {
    const data = JSON.parse(raw.toString());
    if (!data || typeof data !== "object" || Array.isArray(data)) throw Error();
    return data;
  } catch {
    throw new Fault(400, "Expected a JSON object");
  }
}
