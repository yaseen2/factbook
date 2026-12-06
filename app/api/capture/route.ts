import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, Type } from "@google/genai";
import { requireApiAuth } from "@/lib/auth";
import {
  buildSystemPrompt,
  CaptureRecord,
  DEFAULT_MODEL,
  PREDEFINED_CATEGORIES,
} from "@/lib/constants";
import {
  formatGoogleAuthError,
  syncCategoriesToGoogleDoc,
  verifyGoogleDocConnection,
} from "@/lib/gdocs";
import { getRecord, isKvConfigured, updateRecord, upsertRecord } from "@/lib/kv";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Safe loop-fallback Gemini caller
async function executeGeminiWithFallback(
  keys: string[],
  model: string,
  promptInput: string,
  systemInstruction?: string,
  responseSchema?: any
) {
  const userKeys = keys.map((k) => k.trim()).filter(Boolean);
  const defaultEnvKeys = process.env.GEMINI_API_KEY
    ? process.env.GEMINI_API_KEY.split(/[\n,;]+/).map((k) => k.trim()).filter(Boolean)
    : [];
  const activeKeys = userKeys.length > 0 ? userKeys : defaultEnvKeys;

  if (activeKeys.length === 0 || !activeKeys[0]) {
    throw new Error(
      "No Gemini API Keys configured. Please paste your API Key in the Settings page or set GEMINI_API_KEY on the server."
    );
  }

  let lastError: any = null;

  for (let i = 0; i < activeKeys.length; i++) {
    const key = activeKeys[i];
    try {
      const ai = new GoogleGenAI({
        apiKey: key,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const response = await ai.models.generateContent({
        model: model || DEFAULT_MODEL,
        contents: promptInput,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: responseSchema || undefined,
          temperature: 0.2,
        },
      });

      if (response && response.text) {
        return {
          text: response.text.trim(),
          keyUsedIndex: i + 1,
          totalKeys: activeKeys.length,
        };
      }
    } catch (e: any) {
      console.error(`Gemini call failed with key #${i + 1} (${key.slice(0, 6)}...):`, e.message || e);
      lastError = e;
    }
  }

  throw new Error(
    `Failed after trying ${activeKeys.length} Gemini API keys. Last error: ${
      lastError?.message || lastError || "Unknown error"
    }`
  );
}

export async function POST(req: NextRequest) {
  const authError = requireApiAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json();
    const { text, sourceUrl, sourceTitle, context, forcedCategory, settings, id } = body;

    const docId =
      settings?.googleDocId && String(settings.googleDocId).trim()
        ? String(settings.googleDocId).trim()
        : (process.env.GOOGLE_DOC_ID || "").trim();

    const serviceAccountJsonStr =
      settings?.serviceAccount && String(settings.serviceAccount).trim()
        ? String(settings.serviceAccount).trim()
        : (process.env.GOOGLE_SERVICE_ACCOUNT || process.env.SERVICE_ACCOUNT || "").trim();

    // Live connection & tab-matching verification ping
    if (text === "VERIFY_INTEGRATION_TEST_DUMMY_CLIP_PING") {
      if (!docId || !serviceAccountJsonStr) {
        return NextResponse.json(
          {
            error:
              "Missing Google Doc ID or Service Account JSON (neither provided in Settings nor set on server).",
          },
          { status: 400 }
        );
      }

      try {
        const verification = await verifyGoogleDocConnection({
          docId,
          serviceAccountJsonStr,
        });
        return NextResponse.json({
          success: true,
          ...verification,
        });
      } catch (err: any) {
        return NextResponse.json(
          { error: formatGoogleAuthError(err) },
          { status: 400 }
        );
      }
    }

    if (!text || typeof text !== "string" || !text.trim()) {
      return NextResponse.json({ error: "Captured text is required" }, { status: 400 });
    }

    const modelToUse = settings?.model || process.env.MODEL || DEFAULT_MODEL;
    const envKeys = process.env.GEMINI_API_KEY
      ? process.env.GEMINI_API_KEY.split(/[\n,;]+/).map((k) => k.trim()).filter(Boolean)
      : [];
    const userKeys =
      Array.isArray(settings?.geminiKeys) && settings.geminiKeys.length > 0
        ? settings.geminiKeys
        : envKeys;

    const recordId = id && String(id).trim() ? String(id).trim() : randomUUID();

    // O(1) Idempotent deduplication check in Redis if caller supplied an explicit id
    if (id && docId && isKvConfigured) {
      try {
        const duplicate = await getRecord(docId, recordId);
        if (duplicate) {
          const docSyncAttempted = Boolean(docId && serviceAccountJsonStr);
          let syncResults = duplicate.syncResults || [];
          let dupDocSyncOk =
            Array.isArray(syncResults) &&
            syncResults.length > 0 &&
            syncResults.every((s) => s.status === "success");

          // If previously structured by Gemini but Google Docs sync failed, retry Doc sync without re-billing Gemini
          let finalRecord = duplicate;
          if (docSyncAttempted && !dupDocSyncOk) {
            syncResults = await syncCategoriesToGoogleDoc({
              docId,
              serviceAccountJsonStr,
              categories: duplicate.categories || ["Miscellaneous"],
              formattedText: duplicate.formattedText,
              sourceTitle: duplicate.sourceTitle,
              sourceUrl: duplicate.sourceUrl,
            });
            dupDocSyncOk =
              syncResults.length > 0 && syncResults.every((s) => s.status === "success");
            const updated = await updateRecord(docId, recordId, { syncResults });
            if (updated) {
              finalRecord = updated;
            }
          }

          return NextResponse.json({
            success: true,
            result: {
              id: finalRecord.id,
              record: finalRecord,
              categories: finalRecord.categories,
              formattedText: finalRecord.formattedText,
              docSyncOk: dupDocSyncOk,
              docSyncAttempted,
              aiMeta: {
                model: finalRecord.modelUsed,
                cached: true,
              },
              syncMeta: syncResults,
            },
          });
        }
      } catch (kvError: any) {
        console.warn("Redis deduplication check bypassed safely:", kvError?.message || kvError);
      }
    }

    // 1. Setup Gemini Prompting (always enforces allowed categories even with customPrompt)
    const validForcedCategory =
      typeof forcedCategory === "string" && PREDEFINED_CATEGORIES.includes(forcedCategory.trim())
        ? forcedCategory.trim()
        : undefined;

    const systemPrompt = buildSystemPrompt(settings?.customPrompt, validForcedCategory);

    const userPrompt = `RAW CAPTURED TEXT:
"""
${text}
"""

SOURCE METADATA:
URL: ${sourceUrl || "Not specified"}
Page Title: ${sourceTitle || "Not specified"}

STUDENT EXPLANATORY CONTEXT / FIELD WORK:
"""
${context || "No context provided."}
"""`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        categories: {
          type: Type.ARRAY,
          items: {
            type: Type.STRING,
          },
          description:
            "List containing exactly one category representing the single best, most suitable academic fit matching predefined subjects.",
        },
        formattedText: {
          type: Type.STRING,
          description:
            "Synthesized academic note containing the argument, evidence, and visual pin title.",
        },
      },
      required: ["categories", "formattedText"],
    };

    // 2. RUN AI ENGINE
    const aiResult = await executeGeminiWithFallback(
      userKeys,
      modelToUse,
      userPrompt,
      systemPrompt,
      responseSchema
    );

    let parsedResult: { categories: string[]; formattedText: string };
    try {
      parsedResult = JSON.parse(aiResult.text);
    } catch {
      console.warn("Retrying direct parse of Gemini fallback string", aiResult.text);
      parsedResult = {
        categories: [validForcedCategory || "Miscellaneous"],
        formattedText: aiResult.text || "Failed to digest evidence text.",
      };
    }

    // Enforce forced category if specified, otherwise strictly validate against predefined subjects
    let matchedCategories: string[];
    if (validForcedCategory) {
      matchedCategories = [validForcedCategory];
    } else {
      const rawCats = Array.isArray(parsedResult.categories) ? parsedResult.categories : [];
      matchedCategories = rawCats.filter((cat) => PREDEFINED_CATEGORIES.includes(cat)).slice(0, 1);
      if (matchedCategories.length === 0) {
        matchedCategories = ["Miscellaneous"];
      }
    }

    const formattedOutputText = (parsedResult.formattedText || "").replace(/\\n/g, "\n").trim();

    // 3. SECURE ATOMIC SYNC TO GOOGLE DOCS
    const docSyncAttempted = Boolean(docId && serviceAccountJsonStr);
    const syncResults = await syncCategoriesToGoogleDoc({
      docId,
      serviceAccountJsonStr,
      categories: matchedCategories,
      formattedText: formattedOutputText,
      sourceTitle: typeof sourceTitle === "string" ? sourceTitle.trim() : undefined,
      sourceUrl: typeof sourceUrl === "string" ? sourceUrl.trim() : undefined,
    });

    const docSyncOk =
      syncResults.length > 0 && syncResults.every((s) => s.status === "success");

    const now = Date.now();
    const newRecord: CaptureRecord = {
      id: recordId,
      timestamp: new Date(now).toLocaleString(),
      createdAt: now,
      originalText: text,
      sourceUrl: typeof sourceUrl === "string" && sourceUrl.trim() ? sourceUrl.trim() : undefined,
      sourceTitle:
        typeof sourceTitle === "string" && sourceTitle.trim() ? sourceTitle.trim() : undefined,
      context: typeof context === "string" && context.trim() ? context.trim() : undefined,
      categories: matchedCategories,
      formattedText: formattedOutputText,
      modelUsed: modelToUse,
      syncResults,
    };

    // 4. ATOMIC UPSERT TO REDIS CLOUD LEDGER
    if (docId && isKvConfigured) {
      try {
        await upsertRecord(docId, newRecord);
      } catch (kvError: any) {
        console.warn("Redis record caching bypassed safely:", kvError?.message || kvError);
      }
    }

    return NextResponse.json({
      success: true,
      result: {
        id: recordId,
        record: newRecord,
        categories: matchedCategories,
        formattedText: formattedOutputText,
        docSyncOk,
        docSyncAttempted,
        aiMeta: {
          model: modelToUse,
          keyUsedIndex: aiResult.keyUsedIndex,
          totalKeys: aiResult.totalKeys,
        },
        syncMeta: syncResults,
      },
    });
  } catch (error: any) {
    console.error("Critical Exception in Factbook capture:", error);
    return NextResponse.json(
      { error: error?.message || "Critical capture process failure." },
      { status: 500 }
    );
  }
}
