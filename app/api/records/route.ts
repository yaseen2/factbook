import { NextRequest, NextResponse } from "next/server";
import { isAuthEnforced, requireApiAuth } from "@/lib/auth";
import { PREDEFINED_CATEGORIES } from "@/lib/constants";
import { deleteRecord, isKvConfigured, listRecords, updateRecord } from "@/lib/kv";

export const dynamic = "force-dynamic";

function resolveDocId(req: NextRequest, bodyDocId?: string): string {
  const { searchParams } = new URL(req.url);
  const candidate = bodyDocId || searchParams.get("docId") || process.env.GOOGLE_DOC_ID || "";
  return candidate.trim();
}

export async function GET(req: NextRequest) {
  const authError = requireApiAuth(req);
  if (authError) return authError;

  try {
    const docId = resolveDocId(req);

    if (!docId) {
      return NextResponse.json({
        success: true,
        records: [],
        isCloud: false,
        authEnforced: isAuthEnforced(),
        message: "No Google Doc ID configured yet.",
      });
    }

    if (!isKvConfigured) {
      return NextResponse.json({
        success: true,
        records: [],
        isCloud: false,
        authEnforced: isAuthEnforced(),
        message: "Redis is not configured on this server. Using local browser storage.",
      });
    }

    const records = await listRecords(docId);

    return NextResponse.json({
      success: true,
      records,
      isCloud: true,
      authEnforced: isAuthEnforced(),
    });
  } catch (error: any) {
    console.error("Error fetching cloud records:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to fetch cloud records." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const authError = requireApiAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const recordId = typeof body?.id === "string" ? body.id.trim() : "";
    const docId = resolveDocId(req, typeof body?.docId === "string" ? body.docId : undefined);

    if (!recordId) {
      return NextResponse.json({ error: "Missing record id" }, { status: 400 });
    }
    if (!docId) {
      return NextResponse.json(
        { error: "Missing docId parameter and fallback GOOGLE_DOC_ID" },
        { status: 400 }
      );
    }
    if (!isKvConfigured) {
      return NextResponse.json(
        { error: "Redis is not configured on this server." },
        { status: 501 }
      );
    }

    const patch: Record<string, any> = {};
    if (typeof body.formattedText === "string" && body.formattedText.trim()) {
      patch.formattedText = body.formattedText.trim();
    }
    if (Array.isArray(body.categories)) {
      const valid = body.categories.filter((c: unknown) =>
        typeof c === "string" && PREDEFINED_CATEGORIES.includes(c)
      );
      if (valid.length > 0) {
        patch.categories = valid.slice(0, 1);
      }
    }
    if (typeof body.sourceTitle === "string") {
      patch.sourceTitle = body.sourceTitle.trim() || undefined;
    }
    if (typeof body.sourceUrl === "string") {
      patch.sourceUrl = body.sourceUrl.trim() || undefined;
    }
    if (typeof body.context === "string") {
      patch.context = body.context.trim() || undefined;
    }

    const updated = await updateRecord(docId, recordId, patch);
    if (!updated) {
      return NextResponse.json({ error: "Record not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      record: updated,
    });
  } catch (error: any) {
    console.error("Error updating cloud record:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to update cloud record." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const authError = requireApiAuth(req);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(req.url);
    const recordId = (searchParams.get("id") || "").trim();
    const docId = resolveDocId(req);

    if (!recordId) {
      return NextResponse.json({ error: "Missing id parameter" }, { status: 400 });
    }
    if (!docId) {
      return NextResponse.json(
        { error: "Missing docId parameter and fallback GOOGLE_DOC_ID" },
        { status: 400 }
      );
    }
    if (!isKvConfigured) {
      return NextResponse.json(
        { error: "Redis is not configured on this server." },
        { status: 501 }
      );
    }

    const deleted = await deleteRecord(docId, recordId);

    return NextResponse.json({
      success: true,
      deleted,
    });
  } catch (error: any) {
    console.error("Error deleting cloud record:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to delete cloud record." },
      { status: 500 }
    );
  }
}
