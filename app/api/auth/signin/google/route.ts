import NextAuth from "next-auth";
import { auth } from "../../../../../lib/server/base";
const handler = NextAuth(auth);
export function POST(req: Request) {
  return handler(req, {
    params: Promise.resolve({ nextauth: ["signin", "google"] }),
  });
}
export function GET(req: Request) {
  return Response.redirect(
    new URL("/api/auth/signin", process.env.NEXTAUTH_URL || req.url),
    302,
  );
}
