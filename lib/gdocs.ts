import { google, type docs_v1 } from "googleapis";
import { PREDEFINED_CATEGORIES, type SyncStatus } from "./constants";

export interface CommonTab {
  tabId?: string;
  tabProperties?: {
    tabId: string;
    title: string;
    index?: number;
    nestingLevel?: number;
  };
  childTabs?: CommonTab[];
  documentTab?: {
    body?: {
      content?: docs_v1.Schema$StructuralElement[];
    };
  };
}

export interface TabMatchResult {
  tab: CommonTab | null;
  matchedTabTitle?: string;
  fallbackUsed: boolean;
  matchReason: string;
}

export interface StyleRange {
  start: number;
  end: number;
}

export function flattenTabs(tabsList: CommonTab[]): CommonTab[] {
  const result: CommonTab[] = [];
  for (const t of tabsList || []) {
    if (!t) continue;
    result.push(t);
    if (t.childTabs && t.childTabs.length > 0) {
      result.push(...flattenTabs(t.childTabs));
    }
  }
  return result;
}

function normalizeForMatch(str: string): string {
  return str
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

function extractMatchWords(str: string): string[] {
  return str
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && w !== "and" && w !== "the" && w !== "of");
}

/**
 * Scores all Google Doc tabs against a target category title and picks the highest
 * scoring match rather than early-returning on loose substrings.
 */
export function findTabByTitle(tabs: CommonTab[], title: string): TabMatchResult {
  const allTabs = flattenTabs(tabs);
  if (allTabs.length === 0) {
    return { tab: null, fallbackUsed: false, matchReason: "No tabs in document" };
  }

  const normalizedTitle = title.trim();
  const searchLower = normalizedTitle.toLowerCase();
  const normSearch = normalizeForMatch(normalizedTitle);
  const targetWords = extractMatchWords(normalizedTitle);

  let bestTab: CommonTab | null = null;
  let bestScore = 0;
  let bestReason = "";

  for (const tab of allTabs) {
    const tabTitle = (tab.tabProperties?.title || "").trim();
    if (!tabTitle) continue;

    const tabLower = tabTitle.toLowerCase();
    const normTab = normalizeForMatch(tabTitle);
    const tabWords = extractMatchWords(tabTitle);

    let score = 0;
    let reason = "";

    if (tabLower === searchLower) {
      score = 1.0;
      reason = "exact";
    } else if (normTab && normTab === normSearch) {
      score = 0.95;
      reason = "normalized-exact";
    } else {
      // Word-token overlap (allow prefix match only for tokens >= 4 chars, e.g., "develop" <-> "development")
      if (targetWords.length > 0 && tabWords.length > 0) {
        const matched = targetWords.filter((w) =>
          tabWords.some(
            (tw) =>
              tw === w ||
              (w.length >= 4 && tw.startsWith(w)) ||
              (tw.length >= 4 && w.startsWith(tw))
          )
        );
        if (matched.length > 0) {
          const overlap = matched.length / Math.max(targetWords.length, tabWords.length);
          const weighted = 0.4 + overlap * 0.5; // range [0.4..0.9]
          if (overlap >= 0.34 && weighted > score) {
            score = weighted;
            reason = `word-overlap(${overlap.toFixed(2)})`;
          }
        }
      }

      // Safe substring match only when the shorter normalized label is at least 6 chars
      const minLen = Math.min(normTab.length, normSearch.length);
      if (minLen >= 6 && (normTab.includes(normSearch) || normSearch.includes(normTab))) {
        if (0.72 > score) {
          score = 0.72;
          reason = "substring";
        }
      }

      // Prefix fallback for truncated tabs (at least 8 normalized chars)
      if (
        normTab.length >= 8 &&
        normSearch.length >= 8 &&
        normTab.substring(0, 8) === normSearch.substring(0, 8)
      ) {
        if (0.58 > score) {
          score = 0.58;
          reason = "prefix-8";
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestTab = tab;
      bestReason = reason;
    }
  }

  if (bestTab && bestScore >= 0.45) {
    return {
      tab: bestTab,
      matchedTabTitle: bestTab.tabProperties?.title,
      fallbackUsed: false,
      matchReason: bestReason,
    };
  }

  // Fallback 1: explicit "Miscellaneous" tab if present (and we weren't already searching for it)
  const miscTab = allTabs.find((t) => {
    const tNorm = normalizeForMatch(t.tabProperties?.title || "");
    return tNorm === "miscellaneous" || tNorm === "misc";
  });
  if (miscTab) {
    return {
      tab: miscTab,
      matchedTabTitle: miscTab.tabProperties?.title,
      fallbackUsed: true,
      matchReason: "fallback-miscellaneous",
    };
  }

  // Fallback 2: first tab in document
  return {
    tab: allTabs[0],
    matchedTabTitle: allTabs[0].tabProperties?.title,
    fallbackUsed: true,
    matchReason: "fallback-first-tab",
  };
}

export function parseMarkdownAndBuildStyles(text: string): {
  plainText: string;
  boldRanges: StyleRange[];
} {
  let plainText = "";
  const boldRanges: StyleRange[] = [];

  const preparedText = text.replace(/\\n/g, "\n").replace(/\r\n/g, "\n").trim();

  let i = 0;
  let inBold = false;
  let boldStart = 0;

  while (i < preparedText.length) {
    if (preparedText.substring(i, i + 2) === "**") {
      if (!inBold) {
        inBold = true;
        boldStart = plainText.length;
      } else {
        inBold = false;
        if (plainText.length > boldStart) {
          boldRanges.push({ start: boldStart, end: plainText.length });
        }
      }
      i += 2;
    } else {
      plainText += preparedText[i];
      i++;
    }
  }

  if (inBold && plainText.length > boldStart) {
    boldRanges.push({ start: boldStart, end: plainText.length });
  }

  // Auto-bold headline (first line / 📌 line) and canonical section labels
  const lines = plainText.split("\n");
  let currentOffset = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const trimmed = line.trim();

    if (line.length > 0 && (lineIndex === 0 || trimmed.startsWith("📌"))) {
      if (!boldRanges.some((r) => r.start <= currentOffset && r.end >= currentOffset + line.length)) {
        boldRanges.push({ start: currentOffset, end: currentOffset + line.length });
      }
    } else if (line.length > 0) {
      const upper = trimmed.toUpperCase();
      const labels = [
        "THE ARGUMENT:",
        "ARGUMENT:",
        "THE EVIDENCE:",
        "EVIDENCE:",
        "THE CLAIMS:",
        "THE ANALYSIS:",
      ];

      for (const label of labels) {
        if (upper.startsWith(label)) {
          const relativeStart = currentOffset + line.indexOf(trimmed);
          const relativeEnd = relativeStart + label.length;
          if (
            relativeEnd > relativeStart &&
            !boldRanges.some((r) => r.start <= relativeStart && r.end >= relativeEnd)
          ) {
            boldRanges.push({ start: relativeStart, end: relativeEnd });
          }
          break;
        }
      }
    }
    currentOffset += line.length + 1;
  }

  return { plainText, boldRanges };
}

export function isValidHttpUrl(url?: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export interface BuildDocsRequestsInput {
  targetIndex: number;
  selectedTabId: string | null;
  formattedText: string;
  sourceTitle?: string;
  sourceUrl?: string;
}

/**
 * Builds an atomic list of Google Docs batchUpdate requests:
 * 1. Inserts card text (+ conditional Source link ONLY if an HTTP/HTTPS URL is present)
 * 2. Resets inherited text & paragraph styles across the inserted range
 * 3. Applies bold + indigo headline styling and clickable source hyperlink
 * 4. Applies a clean native horizontal divider (borderBottom) under the card's last line,
 *    followed by a clean unbordered trailing paragraph so future inserts never inherit borders.
 */
export function buildGoogleDocsInsertRequests(
  input: BuildDocsRequestsInput
): docs_v1.Schema$Request[] {
  const { targetIndex, selectedTabId, formattedText, sourceTitle, sourceUrl } = input;
  const tabIdProp = selectedTabId ? { tabId: selectedTabId } : {};

  const { plainText, boldRanges } = parseMarkdownAndBuildStyles(formattedText);
  const validUrl = isValidHttpUrl(sourceUrl);

  const leading = targetIndex > 1 ? "\n" : "";
  const leadingLen = leading.length;

  let cardBody = plainText;
  let sourceLineStartInBody: number | null = null;
  let sourceLinkStartInBody: number | null = null;
  let sourceLinkEndInBody: number | null = null;

  if (validUrl) {
    const linkLabel = sourceTitle && sourceTitle.trim() ? sourceTitle.trim() : validUrl;
    const prefix = "Source: ";
    const separator = "\n";
    sourceLineStartInBody = cardBody.length + separator.length;
    sourceLinkStartInBody = sourceLineStartInBody + prefix.length;
    sourceLinkEndInBody = sourceLinkStartInBody + linkLabel.length;
    cardBody = `${cardBody}${separator}${prefix}${linkLabel}`;
  }

  // Locate the final content line inside cardBody to attach the horizontal divider borderBottom
  const lastNewlineIdx = cardBody.lastIndexOf("\n");
  const lastLineStartInBody = lastNewlineIdx === -1 ? 0 : lastNewlineIdx + 1;
  const lastLineEndInBody = cardBody.length;

  // End with "\n\n": first "\n" terminates the divider paragraph; second "\n" creates a clean
  // unbordered trailing paragraph so subsequent inserts at endIndex - 1 never inherit the border.
  const payload = `${leading}${cardBody}\n\n`;
  const payloadEndIndex = targetIndex + payload.length;
  const bodyBaseIndex = targetIndex + leadingLen;

  const requests: docs_v1.Schema$Request[] = [];

  // 1. Insert the entire text payload
  requests.push({
    insertText: {
      text: payload,
      location: {
        index: targetIndex,
        ...tabIdProp,
      },
    },
  });

  // 2. Reset inherited text styles across all newly inserted characters
  requests.push({
    updateTextStyle: {
      textStyle: {},
      fields: "bold,italic,underline,foregroundColor,fontSize,link",
      range: {
        startIndex: targetIndex,
        endIndex: payloadEndIndex,
        ...tabIdProp,
      },
    },
  });

  // 3. Reset inherited paragraph styles (clears any leftover borderBottom/spaceBelow)
  requests.push({
    updateParagraphStyle: {
      paragraphStyle: {},
      fields: "borderBottom,spaceBelow",
      range: {
        startIndex: targetIndex,
        endIndex: payloadEndIndex,
        ...tabIdProp,
      },
    },
  });

  // 4. Bold ranges (section labels & markdown bold spans)
  for (const range of boldRanges) {
    if (range.end > range.start) {
      requests.push({
        updateTextStyle: {
          textStyle: { bold: true },
          fields: "bold",
          range: {
            startIndex: bodyBaseIndex + range.start,
            endIndex: bodyBaseIndex + range.end,
            ...tabIdProp,
          },
        },
      });
    }
  }

  // 5. Headline styling (first line: 12pt bold deep indigo)
  const firstLineLen = plainText.split("\n")[0]?.length || 0;
  if (firstLineLen > 0) {
    requests.push({
      updateTextStyle: {
        textStyle: {
          fontSize: { magnitude: 12, unit: "PT" },
          bold: true,
          foregroundColor: {
            color: {
              rgbColor: { red: 0.11, green: 0.1, blue: 0.29 },
            },
          },
        },
        fields: "fontSize,bold,foregroundColor",
        range: {
          startIndex: bodyBaseIndex,
          endIndex: bodyBaseIndex + firstLineLen,
          ...tabIdProp,
        },
      },
    });
  }

  // 6. Conditional clickable Source link styling (only when a valid HTTP/HTTPS URL was provided)
  if (
    validUrl &&
    sourceLineStartInBody !== null &&
    sourceLinkStartInBody !== null &&
    sourceLinkEndInBody !== null
  ) {
    // Muted label "Source: "
    requests.push({
      updateTextStyle: {
        textStyle: {
          fontSize: { magnitude: 9.5, unit: "PT" },
          italic: true,
          foregroundColor: {
            color: {
              rgbColor: { red: 0.42, green: 0.45, blue: 0.5 },
            },
          },
        },
        fields: "fontSize,italic,foregroundColor",
        range: {
          startIndex: bodyBaseIndex + sourceLineStartInBody,
          endIndex: bodyBaseIndex + sourceLinkStartInBody,
          ...tabIdProp,
        },
      },
    });

    // Clickable hyperlink text
    requests.push({
      updateTextStyle: {
        textStyle: {
          fontSize: { magnitude: 9.5, unit: "PT" },
          link: { url: validUrl },
          foregroundColor: {
            color: {
              rgbColor: { red: 0.15, green: 0.39, blue: 0.92 },
            },
          },
        },
        fields: "fontSize,link,foregroundColor",
        range: {
          startIndex: bodyBaseIndex + sourceLinkStartInBody,
          endIndex: bodyBaseIndex + sourceLinkEndInBody,
          ...tabIdProp,
        },
      },
    });
  }

  // 7. Clean native horizontal divider under the card's final content paragraph
  if (lastLineEndInBody > lastLineStartInBody) {
    requests.push({
      updateParagraphStyle: {
        paragraphStyle: {
          borderBottom: {
            color: {
              color: {
                rgbColor: { red: 0.8, green: 0.83, blue: 0.88 },
              },
            },
            dashStyle: "SOLID",
            padding: { magnitude: 8, unit: "PT" },
            width: { magnitude: 1, unit: "PT" },
          },
          spaceBelow: { magnitude: 10, unit: "PT" },
        },
        fields: "borderBottom,spaceBelow",
        range: {
          startIndex: bodyBaseIndex + lastLineStartInBody,
          endIndex: bodyBaseIndex + lastLineEndInBody,
          ...tabIdProp,
        },
      },
    });
  }

  return requests;
}

export function parseAndSanitizeServiceAccount(serviceAccountInput: unknown): Record<string, any> | null {
  if (!serviceAccountInput) return null;
  let sa: any;
  if (typeof serviceAccountInput === "object") {
    sa = { ...(serviceAccountInput as Record<string, any>) };
  } else if (typeof serviceAccountInput === "string") {
    let raw = serviceAccountInput.trim();
    if (!raw.startsWith("{") && !raw.startsWith('"')) {
      try {
        const decoded = Buffer.from(raw, "base64").toString("utf-8");
        if (decoded.trim().startsWith("{")) {
          raw = decoded.trim();
        }
      } catch {
        // Ignore base64 decode failure and attempt JSON.parse below
      }
    }
    try {
      sa = JSON.parse(raw);
    } catch {
      try {
        sa = JSON.parse(JSON.parse(raw));
      } catch {
        throw new Error("Invalid Service Account JSON format: Unable to parse JSON string.");
      }
    }
  }

  if (!sa || typeof sa !== "object") {
    throw new Error("Invalid Service Account JSON: parsed result is not an object.");
  }

  if (sa.private_key && typeof sa.private_key === "string") {
    sa.private_key = sa.private_key
      .replace(/\\n/g, "\n")
      .replace(/\r\n/g, "\n")
      .trim();
  }

  return sa;
}

function createDocsClient(serviceAccountInput: unknown) {
  const sa = parseAndSanitizeServiceAccount(serviceAccountInput);
  if (!sa) {
    throw new Error("Missing Google Service Account credentials.");
  }
  const auth = new google.auth.GoogleAuth({
    credentials: sa,
    scopes: ["https://www.googleapis.com/auth/documents"],
  });
  return google.docs({ version: "v1", auth });
}

function getAppendIndex(content?: docs_v1.Schema$StructuralElement[]): number {
  if (!content || content.length === 0) return 1;
  const lastElement = content[content.length - 1];
  if (lastElement && typeof lastElement.endIndex === "number" && lastElement.endIndex > 1) {
    return Math.max(1, lastElement.endIndex - 1);
  }
  return 1;
}

export function formatGoogleAuthError(err: any): string {
  const raw = err?.message || String(err);
  if (raw.includes("invalid_grant") || raw.includes("Invalid jwt signature")) {
    return "invalid_grant: Invalid JWT signature. Google Cloud rejected this Service Account key (deleted, expired, or malformed). Generate a fresh JSON key in Google Cloud IAM and update Settings or Vercel env vars.";
  }
  return raw;
}

export async function verifyGoogleDocConnection(params: {
  docId: string;
  serviceAccountJsonStr: string;
}): Promise<{
  documentTitle: string;
  tabs: string[];
  categoryMatches: Array<{ category: string; matchedTab: string | null; fallbackUsed: boolean }>;
}> {
  const docsClient = createDocsClient(params.serviceAccountJsonStr);
  const doc = await docsClient.documents.get({
    documentId: params.docId.trim(),
    includeTabsContent: true,
  });

  const tabs = (doc.data.tabs as CommonTab[]) || [];
  const allTabs = flattenTabs(tabs);
  const tabTitles = allTabs
    .map((t) => t.tabProperties?.title)
    .filter((t): t is string => Boolean(t));

  const categoryMatches = PREDEFINED_CATEGORIES.map((category) => {
    const match = findTabByTitle(tabs, category);
    return {
      category,
      matchedTab: match.matchedTabTitle || null,
      fallbackUsed: match.fallbackUsed,
    };
  });

  return {
    documentTitle: doc.data.title || "Untitled Google Doc",
    tabs: tabTitles,
    categoryMatches,
  };
}

export async function syncCategoriesToGoogleDoc(params: {
  docId: string;
  serviceAccountJsonStr: string;
  categories: string[];
  formattedText: string;
  sourceTitle?: string;
  sourceUrl?: string;
}): Promise<SyncStatus[]> {
  const { docId, serviceAccountJsonStr, categories, formattedText, sourceTitle, sourceUrl } = params;

  if (!docId?.trim() || !serviceAccountJsonStr?.trim()) {
    return categories.map((cat) => ({
      category: cat,
      status: "skipped",
      details: "Google Doc credentials not configured.",
    }));
  }

  try {
    const docsClient = createDocsClient(serviceAccountJsonStr);
    const doc = await docsClient.documents.get({
      documentId: docId.trim(),
      includeTabsContent: true,
    });

    const tabs = (doc.data.tabs as CommonTab[]) || [];
    const hasTabs = tabs.length > 0;
    const syncResults: SyncStatus[] = [];

    for (const cat of categories) {
      try {
        let selectedTabId: string | null = null;
        let matchedTabTitle: string | undefined;
        let fallbackUsed = false;
        let targetIndex = 1;

        if (hasTabs) {
          const match = findTabByTitle(tabs, cat);
          if (match.tab) {
            selectedTabId = match.tab.tabProperties?.tabId || match.tab.tabId || null;
            matchedTabTitle = match.matchedTabTitle;
            fallbackUsed = match.fallbackUsed;
            targetIndex = getAppendIndex(match.tab.documentTab?.body?.content);
          }
        } else {
          targetIndex = getAppendIndex(doc.data.body?.content);
        }

        const requests = buildGoogleDocsInsertRequests({
          targetIndex,
          selectedTabId,
          formattedText,
          sourceTitle,
          sourceUrl,
        });

        try {
          // Single atomic batchUpdate: insert + reset + rich styling + horizontal divider
          await docsClient.documents.batchUpdate({
            documentId: docId.trim(),
            requestBody: { requests },
          });
        } catch (atomicErr: any) {
          // Fallback: if styling fails for any edge case, still commit plain text safely
          console.warn(
            "Atomic styled Google Docs batchUpdate failed; retrying plain insert:",
            atomicErr?.message || atomicErr
          );
          await docsClient.documents.batchUpdate({
            documentId: docId.trim(),
            requestBody: { requests: [requests[0]] },
          });
        }

        const detailMsg = matchedTabTitle
          ? fallbackUsed
            ? `No exact tab for '${cat}'; appended to fallback tab '${matchedTabTitle}'`
            : `Synced to tab '${matchedTabTitle}'`
          : "Appended to Doc Main Body";

        syncResults.push({
          category: cat,
          status: "success",
          matchedTabTitle,
          fallbackUsed,
          details: detailMsg,
        });
      } catch (error: any) {
        console.error(`Doc sync failure for category '${cat}':`, error);
        syncResults.push({
          category: cat,
          status: "failed",
          details: formatGoogleAuthError(error),
        });
      }
    }

    return syncResults;
  } catch (err: any) {
    console.error("Auth / Doc fetching failure:", err);
    const errorMsg = formatGoogleAuthError(err);
    return categories.map((cat) => ({
      category: cat,
      status: "failed",
      details: `Doc communication failed: ${errorMsg}`,
    }));
  }
}
