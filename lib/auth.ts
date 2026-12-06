import { timingSafeEqual } from "crypto";
import { type NextRequest, NextResponse } from "next/server";

export function isAuthEnforced(): boolean {
  return Boolean(process.env.APP_ACCESS_TOKEN && process.env.APP_ACCESS_TOKEN.trim().length > 0);
}

export function extractRequestToken(req: NextRequest): string {
  const authHeader = req.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  const customHeader = req.headers.get("x-factbook-token");
  if (customHeader) {
    return customHeader.trim();
  }
  return "";
}

export function tokensMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Verifies API request authorization when APP_ACCESS_TOKEN is configured.
 * Returns null if authorized (or if APP_ACCESS_TOKEN is not yet configured),
 * or a 401 NextResponse if rejected.
 */
export function requireApiAuth(req: NextRequest): NextResponse | null {
  const expected = process.env.APP_ACCESS_TOKEN?.trim() || "";
  if (!expected) {
    return null;
  }

  const provided = extractRequestToken(req);
  if (!tokensMatch(provided, expected)) {
    return NextResponse.json(
      {
        error:
          "Unauthorized: Invalid or missing Workspace Access Token. Configure your Access Token in Settings.",
        code: "UNAUTHORIZED",
      },
      { status: 401 }
    );
  }

  return null;
}
