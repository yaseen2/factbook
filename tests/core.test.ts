import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSystemPrompt,
  PREDEFINED_CATEGORIES,
} from "../lib/constants";
import { tokensMatch } from "../lib/auth";
import {
  buildGoogleDocsInsertRequests,
  findTabByTitle,
  isValidHttpUrl,
  parseAndSanitizeServiceAccount,
  parseMarkdownAndBuildStyles,
  type CommonTab,
} from "../lib/gdocs";
import { extractSortScore } from "../lib/kv";

const SAMPLE_TABS: CommonTab[] = [
  { tabProperties: { tabId: "t1", title: "Economy & Development" } },
  { tabProperties: { tabId: "t2", title: "Democracy and Governance" } },
  { tabProperties: { tabId: "t3", title: "Foreign Policy & Geopolit..." } },
  { tabProperties: { tabId: "t4", title: "Law" } },
  {
    tabProperties: { tabId: "t5", title: "General" },
    childTabs: [{ tabProperties: { tabId: "t6", title: "Miscellaneous" } }],
  },
];

test("findTabByTitle matches exact, normalized &, truncated, and child tabs", () => {
  const exact = findTabByTitle(SAMPLE_TABS, "Economy & Development");
  assert.equal(exact.tab?.tabProperties?.tabId, "t1");
  assert.equal(exact.fallbackUsed, false);

  const normAnd = findTabByTitle(SAMPLE_TABS, "Democracy & Governance");
  assert.equal(normAnd.tab?.tabProperties?.tabId, "t2");
  assert.equal(normAnd.fallbackUsed, false);

  const truncated = findTabByTitle(SAMPLE_TABS, "Foreign Policy & Geopolitics");
  assert.equal(truncated.tab?.tabProperties?.tabId, "t3");
  assert.equal(truncated.fallbackUsed, false);

  // Short tab "Law" must NOT hijack an unrelated category; should fall back to Miscellaneous child tab
  const unmatched = findTabByTitle(SAMPLE_TABS, "Climate Change & Environment");
  assert.equal(unmatched.tab?.tabProperties?.tabId, "t6");
  assert.equal(unmatched.fallbackUsed, true);
  assert.equal(unmatched.matchedTabTitle, "Miscellaneous");
});

test("parseMarkdownAndBuildStyles strips ** and tracks accurate UTF-16 bold ranges", () => {
  const sample =
    "📌 STATISTIC - Fiscal Deficit\n\n**THE ARGUMENT:**\nStructural deficits constrain **growth**.\n\n**THE EVIDENCE:**\nWorld Bank data shows a 30% drop.";
  const { plainText, boldRanges } = parseMarkdownAndBuildStyles(sample);

  assert.ok(!plainText.includes("**"));
  const extractedBold = boldRanges.map((r) => plainText.slice(r.start, r.end));
  assert.ok(extractedBold.includes("📌 STATISTIC - Fiscal Deficit"));
  assert.ok(extractedBold.includes("THE ARGUMENT:"));
  assert.ok(extractedBold.includes("growth"));
  assert.ok(extractedBold.includes("THE EVIDENCE:"));
});

test("buildGoogleDocsInsertRequests attaches clickable link ONLY when HTTP/HTTPS URL is present and always adds horizontal divider", () => {
  const formattedText =
    "📌 DATA - Energy Crisis\n\n**THE ARGUMENT:**\nCircular debt erodes industrial output.\n\n**THE EVIDENCE:**\nLine losses exceed 18%.";

  // 1. With valid URL -> includes Source line, clickable link style, base reset, and borderBottom divider
  const withLink = buildGoogleDocsInsertRequests({
    targetIndex: 10,
    selectedTabId: "t1",
    formattedText,
    sourceTitle: "Dawn News",
    sourceUrl: "https://www.dawn.com/news/123",
  });

  const insertedTextWithLink = withLink[0].insertText?.text || "";
  assert.ok(insertedTextWithLink.includes("Source: Dawn News"));
  const linkReq = withLink.find((r) => r.updateTextStyle?.textStyle?.link?.url);
  assert.equal(linkReq?.updateTextStyle?.textStyle?.link?.url, "https://www.dawn.com/news/123");

  const dividerReq = withLink.find((r) => r.updateParagraphStyle?.paragraphStyle?.borderBottom);
  assert.ok(dividerReq, "Expected horizontal divider borderBottom request");

  const resetTextReq = withLink.find(
    (r) => r.updateTextStyle?.fields === "bold,italic,underline,foregroundColor,fontSize,link"
  );
  assert.ok(resetTextReq, "Expected full text style reset request");

  // 2. Without URL -> NO Source line and NO link style, still has horizontal divider
  const withoutLink = buildGoogleDocsInsertRequests({
    targetIndex: 1,
    selectedTabId: "t1",
    formattedText,
    sourceTitle: "Physical Book Chapter 4",
    sourceUrl: "",
  });

  const insertedTextWithoutLink = withoutLink[0].insertText?.text || "";
  assert.ok(!insertedTextWithoutLink.includes("Source:"));
  const noLinkReq = withoutLink.find((r) => r.updateTextStyle?.textStyle?.link?.url);
  assert.equal(noLinkReq, undefined);
  assert.ok(withoutLink.find((r) => r.updateParagraphStyle?.paragraphStyle?.borderBottom));

  // 3. With non-HTTP file:// URL -> ignored, no broken link attached
  assert.equal(isValidHttpUrl("file:///C:/notes.pdf"), null);
  assert.equal(isValidHttpUrl("https://example.com/a"), "https://example.com/a");
});

test("buildSystemPrompt always preserves predefined categories even with custom prompt", () => {
  const custom = buildSystemPrompt("Keep summaries under 50 words.");
  assert.ok(custom.includes("Keep summaries under 50 words."));
  for (const cat of PREDEFINED_CATEGORIES) {
    assert.ok(custom.includes(cat), `Missing category: ${cat}`);
  }

  const forced = buildSystemPrompt("", "Economy & Development");
  assert.ok(forced.includes('["Economy & Development"]'));
});

test("tokensMatch performs safe constant-time comparison", () => {
  assert.equal(tokensMatch("secret-123", "secret-123"), true);
  assert.equal(tokensMatch("secret-123", "secret-124"), false);
  assert.equal(tokensMatch("short", "much-longer-secret"), false);
  assert.equal(tokensMatch("", "secret"), false);
});

test("parseAndSanitizeServiceAccount handles base64 and escaped newlines", () => {
  const json = JSON.stringify({
    client_email: "bot@test.iam.gserviceaccount.com",
    private_key: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----",
  });
  const b64 = Buffer.from(json, "utf8").toString("base64");
  const parsed = parseAndSanitizeServiceAccount(b64);
  assert.equal(parsed?.client_email, "bot@test.iam.gserviceaccount.com");
  assert.equal(parsed?.private_key, "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----");
});

test("extractSortScore prefers createdAt then epoch id", () => {
  const score = extractSortScore({
    id: "abc",
    timestamp: "2026-01-01",
    createdAt: 1700000000000,
    originalText: "x",
    categories: ["Miscellaneous"],
    formattedText: "x",
    modelUsed: "gemini-3.5-flash",
    syncResults: [],
  });
  assert.equal(score, 1700000000000);
});
