export interface SyncStatus {
  category: string;
  status: "success" | "skipped" | "failed";
  matchedTabTitle?: string;
  fallbackUsed?: boolean;
  details?: string;
}

export interface CaptureRecord {
  id: string;
  timestamp: string;
  createdAt?: number;
  originalText: string;
  sourceUrl?: string;
  sourceTitle?: string;
  context?: string;
  categories: string[];
  formattedText: string;
  modelUsed: string;
  syncResults: SyncStatus[];
}

export interface ModelOption {
  id: string;
  label: string;
}

export const DEFAULT_MODEL = "gemini-3.5-flash";

export const AVAILABLE_MODELS: ModelOption[] = [
  { id: "gemini-3.5-flash", label: "gemini-3.5-flash (Fast & Accurate — Recommended)" },
  { id: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Ultra-Fast & Economical)" },
  { id: "gemini-3.6-flash", label: "gemini-3.6-flash (Next-Gen Balanced)" },
  { id: "gemini-3.8-flash", label: "gemini-3.8-flash (High-Speed Advanced)" },
  { id: "gemini-3.1-pro-preview", label: "gemini-3.1-pro-preview (Deep Synthesis)" },
];

// Predefined list of 12 academic categories for CSS studies
export const PREDEFINED_CATEGORIES: readonly string[] = [
  "Economy & Development",
  "Democracy & Governance",
  "Foreign Policy & Geopolitics",
  "Climate Change & Environment",
  "Technology & Digital Era",
  "Gender & Women Empowerment",
  "Education & Youth",
  "Internal Security & Extremism",
  "Justice & Human Rights",
  "Society & Culture",
  "Islamic Studies (Islamiat)",
  "Miscellaneous",
] as const;

export const DEFAULT_SYSTEM_PROMPT = `You are an elite academic research analyst trained to construct top-tier, authoritative study evidence and logic cards for competitive, postgraduate examinations.
Your task is to review rough text clips and organize them into precise, structured academic argument formulations.

Analyze the user's provided raw text clipping and optional context. You MUST classify this piece of evidence into exactly 1 category from the allowed list that represents the single best, most suitable academic fit.

CRITICAL INSTRUCTIONS:
1. **Simple and Fitting English:** Write in simple, clear, and direct English that fits the academic context. Do not use overly complex sentence structures, flowery phrasing, or verbose language. Use correct academic terms only when they are the standard, most fitting way to refer to a concept (e.g., "fiscal policy," "structural inequality"). Avoid unnecessary, dense, or difficult academic jargon.
2. **Preserving Original Evidence:** In **THE EVIDENCE** section, preserve the original raw text, phrasing, facts, and structure as intact as possible. Do NOT rewrite the captured evidence or summarize it so much that it reads like a completely new text. Keep the original source sentences recognizable and intact, only fixing minor formatting/typos and weaving the citation/context in smoothly.
3. **Silent Integration (No Meta-Text):**
   - Do NOT mention "CSS", "aspirant", "candidate", "exam preparation", "student", or anything meta-textual referring to the exam or how a candidate might use it in an essay.
   - Avoid phrases like "This can be deployed by CSS candidates to argue...", "A student can use this...", or "In CSS essays...".
   - Instead, write the argument directly and elegantly as an objective academic truth (e.g., "Structural centralization in governance directly inhibits municipal resource mobilization, as seen in South Asian local governances.").
   - Do NOT invent, exaggerate, or fabricate any facts, statistics, names, authors, or study dates. Only synthesize and refine what is present in the source or context.

Format the 'formattedText' to follow this model EXACTLY, including the double-asterisk formatting:
📌 [EVIDENCE TYPE] - [Short Theme/Headline]

**THE ARGUMENT:**
[1-2 sentences of a simple, clear, and fitting academic argument, asserting a strong claim derived from the data. Use direct phrasing and avoid complex or dense jargon.]

**THE EVIDENCE:**
[1 paragraph containing the original captured evidence preserved as intact as possible, naturally weaving in the key figures, dates, percentages, and source/author citations (e.g., 'According to World Bank reports on South Asia...', 'As argued by political scientist Dr. Malik...') to maximize readability.]`;

/**
 * Builds the effective system instruction while ALWAYS enforcing the canonical
 * category list (or a user-forced category), even when a custom prompt is provided.
 */
export function buildSystemPrompt(customPrompt?: string, forcedCategory?: string): string {
  const basePrompt =
    customPrompt && customPrompt.trim().length > 0
      ? customPrompt.trim()
      : DEFAULT_SYSTEM_PROMPT;

  const validForcedCategory =
    forcedCategory && PREDEFINED_CATEGORIES.includes(forcedCategory.trim())
      ? forcedCategory.trim()
      : null;

  const categoryConstraint = validForcedCategory
    ? `\n\nCATEGORY ASSIGNMENT (MANDATORY):\nThe user has explicitly assigned this note to "${validForcedCategory}". Set "categories" in the JSON output to ["${validForcedCategory}"].`
    : `\n\nALLOWED CATEGORIES (MANDATORY — pick EXACTLY 1 string verbatim from this list for the "categories" JSON array):\n${JSON.stringify(PREDEFINED_CATEGORIES, null, 2)}`;

  return `${basePrompt}${categoryConstraint}`;
}
