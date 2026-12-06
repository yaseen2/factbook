import { NextRequest, NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { CaptureRecord, PREDEFINED_CATEGORIES } from "@/lib/constants";
import { syncCategoriesToGoogleDoc } from "@/lib/gdocs";
import { getRecord, isKvConfigured, updateRecord } from "@/lib/kv";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const authError = requireApiAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const { id, record: inlineRecord, settings } = body;

    const docId =
      settings?.googleDocId && String(settings.googleDocId).trim()
        ? String(settings.googleDocId).trim()
        : (process.env.GOOGLE_DOC_ID || "").trim();

    const serviceAccountJsonStr =
      settings?.serviceAccount && String(settings.serviceAccount).trim()
        ? String(settings.serviceAccount).trim()
        : (process.env.GOOGLE_SERVICE_ACCOUNT || process.env.SERVICE_ACCOUNT || "").trim();

    if (!docId || !serviceAccountJsonStr) {
      return NextResponse.json(
        {
          error:
            "Missing Google Doc ID or Service Account JSON. Configure them in Settings or Vercel env vars.",
        },
        { status: 400 }
      );
    }

    let targetRecord: CaptureRecord | null = null;
    if (id && isKvConfigured) {
      targetRecord = await getRecord(docId, String(id));
    }
    if (!targetRecord && inlineRecord && typeof inlineRecord === "object") {
      targetRecord = inlineRecord as CaptureRecord;
    }

    if (!targetRecord || !targetRecord.formattedText) {
      return NextResponse.json(
        { error: "Target record not found or missing formatted text." },
        { status: 404 }
      );
    }

    const validCategories = (targetRecord.categories || []).filter((c) =>
      PREDEFINED_CATEGORIES.includes(c)
    );
    const categories = validCategories.length > 0 ? validCategories.slice(0, 1) : ["Miscellaneous"];

    const syncResults = await syncCategoriesToGoogleDoc({
      docId,
      serviceAccountJsonStr,
      categories,
      formattedText: targetRecord.formattedText,
      sourceTitle: targetRecord.sourceTitle,
      sourceUrl: targetRecord.sourceUrl,
    });

    const docSyncOk =
      syncResults.length > 0 && syncResults.every((s) => s.status === "success");

    let updatedRecord: CaptureRecord = {
      ...targetRecord,
      categories,
      syncResults,
    };

    if (id && isKvConfigured) {
      const persisted = await updateRecord(docId, String(id), {
        categories,
        syncResults,
      });
      if (persisted) {
        updatedRecord = persisted;
      }
    }

    return NextResponse.json({
      success: true,
      docSyncOk,
      syncMeta: syncResults,
      record: updatedRecord,
    });
  } catch (error: any) {
    console.error("Retry Google Docs sync error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to retry Google Docs sync." },
      { status: 500 }
    );
  }
}
