"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  Settings,
  Sparkles,
  Layers,
  Search,
  Copy,
  Check,
  Trash2,
  Cloud,
  BookOpen,
  Database,
  Hash,
  Info,
  ExternalLink,
  Filter,
  Pencil,
  RefreshCw,
  Download,
  ChevronDown,
  ChevronUp,
  X,
  AlertTriangle,
  Lock,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import {
  CaptureRecord,
  DEFAULT_MODEL,
  PREDEFINED_CATEGORIES,
} from "@/lib/constants";

function renderFormattedText(text: string) {
  if (!text) return null;
  const parts = text.split(/\*\*([^*]+)\*\*/g);
  return parts.map((part, index) => {
    if (index % 2 === 1) {
      return (
        <strong key={index} className="font-extrabold text-blue-300">
          {part}
        </strong>
      );
    }
    return part;
  });
}

function renderFormattedCard(text: string) {
  if (!text) return null;

  const lines = text.split("\n");

  let titleLine = "";
  let argumentText = "";
  let evidenceText = "";

  let currentSec: "none" | "argument" | "evidence" = "none";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (
      trimmed.startsWith("📌") ||
      (line === lines.find((l) => l.trim().length > 0) && !titleLine)
    ) {
      titleLine = trimmed;
      continue;
    }

    const upper = trimmed.toUpperCase();
    if (upper.includes("THE ARGUMENT:") || upper.includes("ARGUMENT:")) {
      currentSec = "argument";
      const cleanLine = trimmed
        .replace(/\*\*THE ARGUMENT:\*\*/i, "")
        .replace(/\*\*THE ARGUMENT\*\*/i, "")
        .replace(/THE ARGUMENT:/i, "")
        .replace(/ARGUMENT:/i, "")
        .trim();
      if (cleanLine) argumentText += cleanLine + " ";
      continue;
    }

    if (upper.includes("THE EVIDENCE:") || upper.includes("EVIDENCE:")) {
      currentSec = "evidence";
      const cleanLine = trimmed
        .replace(/\*\*THE EVIDENCE:\*\*/i, "")
        .replace(/\*\*THE EVIDENCE\*\*/i, "")
        .replace(/THE EVIDENCE:/i, "")
        .replace(/EVIDENCE:/i, "")
        .trim();
      if (cleanLine) evidenceText += cleanLine + " ";
      continue;
    }

    if (currentSec === "argument") {
      argumentText += line + "\n";
    } else if (currentSec === "evidence") {
      evidenceText += line + "\n";
    }
  }

  const cleanArgument = argumentText.replace(/\*\*/g, "").trim();
  const cleanEvidence = evidenceText.replace(/\*\*/g, "").trim();

  if (!titleLine || (!cleanArgument && !cleanEvidence)) {
    return (
      <div className="p-3.5 bg-zinc-900/60 border border-zinc-800/80 rounded-lg text-zinc-300 leading-relaxed font-sans text-xs md:text-sm whitespace-pre-line">
        {renderFormattedText(text)}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 pt-1 border-b border-zinc-800 pb-3">
        <span className="text-lg leading-none select-none shrink-0" role="img" aria-label="pin">
          📌
        </span>
        <h3 className="font-sans font-extrabold text-zinc-100 text-sm md:text-base tracking-tight leading-snug">
          {titleLine.replace(/^📌\s*/, "")}
        </h3>
      </div>

      <div className="flex flex-col gap-3.5 mt-2">
        {cleanArgument && (
          <div className="p-4 bg-blue-950/25 border-l-[3.5px] border-blue-500 rounded-r-xl rounded-l-xs space-y-1.5 shadow-sm hover:bg-[#1E1E26] transition duration-200">
            <h4 className="text-[10px] font-mono font-bold text-blue-400 uppercase tracking-widest">
              THE ARGUMENT
            </h4>
            <p className="text-xs md:text-[13px] leading-relaxed text-zinc-200 font-medium font-sans">
              {cleanArgument}
            </p>
          </div>
        )}

        {cleanEvidence && (
          <div className="p-4 bg-zinc-900/40 border border-zinc-800 rounded-xl space-y-1.5 shadow-xs hover:border-zinc-700 transition duration-200">
            <h4 className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-widest">
              THE EVIDENCE
            </h4>
            <p className="text-xs md:text-[13px] leading-relaxed text-zinc-300 font-sans font-normal whitespace-pre-line">
              {cleanEvidence}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function getAuthHeaders(includeJson = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers["Content-Type"] = "application/json";
  }
  if (typeof window !== "undefined") {
    const token = (localStorage.getItem("fb_token") || "").trim();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }
  return headers;
}

function generateClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function AppDashboard() {
  const [capturedText, setCapturedText] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceTitle, setSourceTitle] = useState("");
  const [scholarlyContext, setScholarlyContext] = useState("");
  const [forcedCategory, setForcedCategory] = useState<string>("");

  // Storage State
  const [records, setRecords] = useState<CaptureRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string | null>(null);

  // UI & Async States
  const [isProcessing, setIsProcessing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [authRequired, setAuthRequired] = useState(false);
  const [isCloudConnected, setIsCloudConnected] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [expandedQuoteIds, setExpandedQuoteIds] = useState<Record<string, boolean>>({});

  // Inline Edit State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFormattedText, setEditFormattedText] = useState("");
  const [editCategory, setEditCategory] = useState<string>("Miscellaneous");
  const [editSourceTitle, setEditSourceTitle] = useState("");
  const [editSourceUrl, setEditSourceUrl] = useState("");
  const [editContext, setEditContext] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const showNotice = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(""), 4500);
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker
          .register("/sw.js")
          .catch((err) => console.warn("PWA Service Worker registration skipped:", err));
      }

      const loadRecords = async () => {
        const savedDocId = (localStorage.getItem("fb_doc_id") || "").trim();
        try {
          const url = savedDocId
            ? `/api/records?docId=${encodeURIComponent(savedDocId)}`
            : "/api/records";
          const res = await fetch(url, { headers: getAuthHeaders() });

          if (res.status === 401) {
            setAuthRequired(true);
            setIsCloudConnected(false);
          } else {
            setAuthRequired(false);
            const data = await res.json();
            if (res.ok && data.success && data.isCloud) {
              setRecords(data.records || []);
              setIsCloudConnected(true);
              return;
            }
          }
        } catch (err) {
          console.warn("Failed to load cloud records, falling back to localStorage:", err);
        }

        setIsCloudConnected(false);
        const savedRecords = localStorage.getItem("fb_records");
        if (savedRecords) {
          try {
            setRecords(JSON.parse(savedRecords));
          } catch (e) {
            console.error("Failed to parse local records.", e);
          }
        }
      };

      loadRecords();

      // Read prefilled query params (PWA Share Target / bookmarklet)
      const params = new URLSearchParams(window.location.search);
      const paramText = params.get("text");
      const paramUrl = params.get("url");
      const paramTitle = params.get("title");
      const paramContext = params.get("context");

      if (paramText) setCapturedText(paramText);
      if (paramUrl) setSourceUrl(paramUrl);
      if (paramTitle) setSourceTitle(paramTitle);
      if (paramContext) setScholarlyContext(paramContext);

      if (paramText || paramUrl || paramTitle || paramContext) {
        window.history.replaceState({}, document.title, window.location.pathname);
        showNotice("Imported citation clip directly into workstation. Review and index below.");
      }
    }
  }, []);

  const persistRecords = (updatedRecords: CaptureRecord[]) => {
    setRecords(updatedRecords);
    if (!isCloudConnected) {
      localStorage.setItem("fb_records", JSON.stringify(updatedRecords));
    }
  };

  const getClientSettingsPayload = () => {
    const model = localStorage.getItem("fb_model") || DEFAULT_MODEL;
    const keyStr = localStorage.getItem("fb_keys") || "";
    const docId = (localStorage.getItem("fb_doc_id") || "").trim();
    const sa = (localStorage.getItem("fb_sa") || "").trim();
    const customPrompt = (localStorage.getItem("fb_prompt") || "").trim();
    const geminiKeys = keyStr
      .split("\n")
      .map((k) => k.trim())
      .filter(Boolean);

    return {
      model,
      geminiKeys,
      googleDocId: docId || undefined,
      serviceAccount: sa || undefined,
      customPrompt: customPrompt || undefined,
    };
  };

  const handleCaptureSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!capturedText.trim()) {
      setErrorMsg("Please paste or capture some raw text first.");
      return;
    }

    setIsProcessing(true);
    setErrorMsg("");

    try {
      const clientId = generateClientId();
      const settings = getClientSettingsPayload();

      const response = await fetch("/api/capture", {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          id: clientId,
          text: capturedText,
          sourceUrl: sourceUrl.trim() || undefined,
          sourceTitle: sourceTitle.trim() || undefined,
          context: scholarlyContext.trim() || undefined,
          forcedCategory: forcedCategory || undefined,
          settings,
        }),
      });

      const data = await response.json();

      if (response.status === 401) {
        setAuthRequired(true);
        throw new Error(data.error || "Unauthorized. Add your Access Token in System Settings.");
      }

      if (!response.ok) {
        throw new Error(data.error || "Server processing failure.");
      }

      if (data.success && data.result) {
        setAuthRequired(false);
        const canonicalRecord: CaptureRecord = data.result.record || {
          id: data.result.id || clientId,
          timestamp: new Date().toLocaleString(),
          originalText: capturedText,
          sourceUrl: sourceUrl.trim() || undefined,
          sourceTitle: sourceTitle.trim() || undefined,
          context: scholarlyContext.trim() || undefined,
          categories: data.result.categories,
          formattedText: data.result.formattedText,
          modelUsed: data.result.aiMeta?.model || settings.model,
          syncResults: data.result.syncMeta || [],
        };

        const updated = [
          canonicalRecord,
          ...records.filter((r) => r.id !== canonicalRecord.id),
        ];
        persistRecords(updated);

        // Reset inputs
        setCapturedText("");
        setSourceUrl("");
        setSourceTitle("");
        setScholarlyContext("");
        setForcedCategory("");

        if (data.result.docSyncAttempted && !data.result.docSyncOk) {
          setErrorMsg(
            "Card structured and saved, but Google Docs sync failed. Use the Retry Sync button on the card after checking credentials."
          );
        } else {
          const tabName = canonicalRecord.syncResults?.[0]?.matchedTabTitle;
          const catName = canonicalRecord.categories?.[0] || "Ledger";
          showNotice(
            tabName
              ? `Indexed into "${catName}" and synced to Google Doc tab "${tabName}"!`
              : `Successfully structured and indexed into "${catName}"!`
          );
        }
      }
    } catch (err: any) {
      setErrorMsg(
        err?.message || "Internal failure. Verify your credentials in the System Settings panel."
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCopyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDeleteRecord = async (id: string) => {
    const confirmDelete = window.confirm(
      isCloudConnected
        ? "Delete this captured card from the cloud ledger?"
        : "Delete this captured card from your local browser ledger?"
    );
    if (!confirmDelete) return;

    const previous = records;
    const updated = records.filter((r) => r.id !== id);
    persistRecords(updated);

    if (isCloudConnected) {
      try {
        const savedDocId = (localStorage.getItem("fb_doc_id") || "").trim();
        const url = savedDocId
          ? `/api/records?docId=${encodeURIComponent(savedDocId)}&id=${encodeURIComponent(id)}`
          : `/api/records?id=${encodeURIComponent(id)}`;
        const res = await fetch(url, {
          method: "DELETE",
          headers: getAuthHeaders(),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setRecords(previous);
          setErrorMsg(data.error || "Failed to delete record from cloud database.");
        }
      } catch (err) {
        console.error("Failed to delete record from cloud database:", err);
        setRecords(previous);
        setErrorMsg("Network error while deleting record from cloud database.");
      }
    }
  };

  const startEditingRecord = (rec: CaptureRecord) => {
    setEditingId(rec.id);
    setEditFormattedText(rec.formattedText);
    setEditCategory(rec.categories?.[0] || "Miscellaneous");
    setEditSourceTitle(rec.sourceTitle || "");
    setEditSourceUrl(rec.sourceUrl || "");
    setEditContext(rec.context || "");
  };

  const cancelEditing = () => {
    setEditingId(null);
    setIsSavingEdit(false);
  };

  const handleSaveEdit = async (id: string) => {
    setIsSavingEdit(true);
    setErrorMsg("");

    const patch = {
      formattedText: editFormattedText.trim(),
      categories: [editCategory],
      sourceTitle: editSourceTitle.trim() || undefined,
      sourceUrl: editSourceUrl.trim() || undefined,
      context: editContext.trim() || undefined,
    };

    try {
      if (isCloudConnected) {
        const savedDocId = (localStorage.getItem("fb_doc_id") || "").trim();
        const res = await fetch("/api/records", {
          method: "PATCH",
          headers: getAuthHeaders(true),
          body: JSON.stringify({
            id,
            docId: savedDocId || undefined,
            ...patch,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to save edits to cloud ledger.");
        }
        const updated = records.map((r) => (r.id === id ? data.record : r));
        setRecords(updated);
      } else {
        const updated = records.map((r) => (r.id === id ? { ...r, ...patch } : r));
        persistRecords(updated);
      }

      setEditingId(null);
      showNotice("Card updated! Use 'Sync to Doc' if you want to push the revised card to Google Docs.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not save edits.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleRetrySync = async (rec: CaptureRecord) => {
    setRetryingId(rec.id);
    setErrorMsg("");

    try {
      const settings = getClientSettingsPayload();
      const res = await fetch("/api/records/sync", {
        method: "POST",
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          id: rec.id,
          record: rec,
          settings: {
            googleDocId: settings.googleDocId,
            serviceAccount: settings.serviceAccount,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Google Docs sync retry failed.");
      }

      const updatedRecord: CaptureRecord = data.record || {
        ...rec,
        syncResults: data.syncMeta || rec.syncResults,
      };
      const updatedList = records.map((r) => (r.id === rec.id ? updatedRecord : r));
      persistRecords(updatedList);

      if (data.docSyncOk) {
        const tabName = updatedRecord.syncResults?.[0]?.matchedTabTitle;
        showNotice(
          tabName
            ? `Synced card to Google Doc tab "${tabName}"!`
            : "Synced card to Google Docs successfully!"
        );
      } else {
        const errDetail = updatedRecord.syncResults?.[0]?.details || "Sync failed";
        setErrorMsg(`Google Docs sync failed: ${errDetail}`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to sync card to Google Docs.");
    } finally {
      setRetryingId(null);
    }
  };

  const handleExport = (format: "md" | "json") => {
    if (filteredRecords.length === 0) return;

    let content: string;
    let mime: string;
    let filename: string;
    const dateStamp = new Date().toISOString().slice(0, 10);

    if (format === "json") {
      content = JSON.stringify(filteredRecords, null, 2);
      mime = "application/json;charset=utf-8";
      filename = `factbook-ledger-${dateStamp}.json`;
    } else {
      content = filteredRecords
        .map((rec) => {
          const catLine = `**Category:** ${rec.categories.join(", ")}`;
          const srcLine = rec.sourceUrl
            ? `\n**Source:** ${rec.sourceTitle ? `[${rec.sourceTitle}](${rec.sourceUrl})` : rec.sourceUrl}`
            : rec.sourceTitle
              ? `\n**Source:** ${rec.sourceTitle}`
              : "";
          const ctxLine = rec.context ? `\n**Remarks:** ${rec.context}` : "";
          return `${rec.formattedText}\n\n${catLine}${srcLine}${ctxLine}\n\n---`;
        })
        .join("\n\n");
      mime = "text/markdown;charset=utf-8";
      filename = `factbook-ledger-${dateStamp}.md`;
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const cat of PREDEFINED_CATEGORIES) {
      counts[cat] = 0;
    }
    for (const rec of records) {
      for (const cat of rec.categories || []) {
        counts[cat] = (counts[cat] || 0) + 1;
      }
    }
    return counts;
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      const matchesSearch =
        !q ||
        rec.formattedText.toLowerCase().includes(q) ||
        (rec.originalText && rec.originalText.toLowerCase().includes(q)) ||
        (rec.sourceTitle && rec.sourceTitle.toLowerCase().includes(q)) ||
        (rec.sourceUrl && rec.sourceUrl.toLowerCase().includes(q)) ||
        (rec.context && rec.context.toLowerCase().includes(q)) ||
        (rec.categories || []).some((c) => c.toLowerCase().includes(q));

      if (selectedCategoryFilter) {
        return matchesSearch && (rec.categories || []).includes(selectedCategoryFilter);
      }
      return matchesSearch;
    });
  }, [records, searchQuery, selectedCategoryFilter]);

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-transparent text-zinc-200">
      {/* Main Branding Header */}
      <div className="max-w-7xl mx-auto w-full px-4 md:px-6 mt-6">
        <header className="premium-card p-5 md:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-xl">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-sans font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-zinc-100 to-blue-400 flex items-center flex-wrap gap-2.5 tracking-tight">
              <BookOpen className="w-6 h-6 text-blue-400 shrink-0" />
              Scholar&apos;s Research Ledger
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[9px] font-mono font-bold tracking-wider ${
                  isCloudConnected
                    ? "bg-blue-950/45 text-blue-400 border border-blue-900/50"
                    : "bg-amber-950/35 text-amber-400 border border-amber-900/30"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isCloudConnected ? "bg-blue-500" : "bg-amber-500"
                  } animate-pulse`}
                ></span>
                {isCloudConnected ? "CLOUD" : "LOCAL"}
              </span>
            </h1>
            <p className="text-xs text-zinc-400 font-sans max-w-3xl leading-relaxed">
              Structure raw clippings, policy drafts, and study evidence into CSS argument cards.
              Automatically categorize and synchronize directly into your Google Docs tabs.
            </p>
          </div>

          <Link
            href="/settings"
            className="p-3 bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-xl font-mono text-[10px] font-bold text-zinc-300 inline-flex items-center gap-2 transition-all shadow-sm cursor-pointer hover:border-zinc-700 hover:text-white shrink-0"
            id="settings-link"
          >
            <Settings className="w-3.5 h-3.5 text-zinc-400" />
            WORKSPACE SETTINGS
          </Link>
        </header>

        {authRequired && (
          <div className="mt-4 p-3.5 bg-amber-950/25 border border-amber-800/50 rounded-xl text-xs text-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                This workspace is protected by an Access Token. Enter your{" "}
                <code className="font-mono text-amber-300">APP_ACCESS_TOKEN</code> in Settings to
                connect to your cloud ledger and capture API.
              </span>
            </div>
            <Link
              href="/settings"
              className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-600/50 rounded-lg font-mono text-[10px] font-bold text-amber-200 transition"
            >
              Open Settings →
            </Link>
          </div>
        )}
      </div>

      {/* Main Workspace Split Grid */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 max-w-7xl w-full mx-auto p-4 md:p-6 gap-6">
        {/* Left Column (Input Workbench Pane) - 5/12 Cols */}
        <div className="lg:col-span-5 space-y-6">
          <div className="premium-card p-5 md:p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
              <h2 className="font-sans text-zinc-200 font-bold text-base flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-400" />
                Capture Workstation
              </h2>
              <span className="font-mono text-[9px] bg-blue-950/40 text-blue-400 py-0.5 px-2 rounded-md font-bold uppercase tracking-wider">
                WORKSPACE
              </span>
            </div>

            <form onSubmit={handleCaptureSubmit} className="space-y-4">
              {/* Text Input area */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="captured-text-input"
                    className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider"
                  >
                    Raw Citation Clipping Text
                  </label>
                  <span className="text-[10px] font-mono font-medium text-zinc-500">
                    {capturedText.length} chars
                  </span>
                </div>
                <textarea
                  id="captured-text-input"
                  rows={5}
                  value={capturedText}
                  onChange={(e) => setCapturedText(e.target.value)}
                  placeholder="Paste raw research statements, book clippings, website stats, or essay paragraphs..."
                  required
                  className="retro-textarea w-full"
                />
              </div>

              {/* Optional Category Override */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="category-override-select"
                  className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider"
                >
                  Target Category
                </label>
                <select
                  id="category-override-select"
                  value={forcedCategory}
                  onChange={(e) => setForcedCategory(e.target.value)}
                  className="retro-input w-full cursor-pointer"
                >
                  <option value="">Auto-Detect Best Fit (Gemini AI)</option>
                  {PREDEFINED_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {/* Source metadata rows */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="source-title-input"
                    className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider"
                  >
                    Source Publisher / Title
                  </label>
                  <input
                    id="source-title-input"
                    type="text"
                    value={sourceTitle}
                    onChange={(e) => setSourceTitle(e.target.value)}
                    placeholder="e.g. Dawn, World Bank Report"
                    className="retro-input"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="source-url-input"
                    className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider"
                  >
                    Source Web URL
                  </label>
                  <input
                    id="source-url-input"
                    type="text"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://... (linked in Google Doc if provided)"
                    className="retro-input"
                  />
                </div>
              </div>

              {/* Student comments */}
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="scholarly-context-input"
                  className="text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-wider"
                >
                  Personal Study Remarks (Optional)
                </label>
                <textarea
                  id="scholarly-context-input"
                  rows={2}
                  value={scholarlyContext}
                  onChange={(e) => setScholarlyContext(e.target.value)}
                  placeholder="Insert notes, outline targets, or analytical connections here..."
                  className="retro-textarea"
                />
              </div>

              {/* Notification blocks */}
              <AnimatePresence>
                {statusMsg && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="p-3 bg-blue-950/20 border border-blue-900/40 text-blue-300 font-medium text-xs flex items-center gap-2 rounded-xl"
                  >
                    <Check className="w-4 h-4 text-blue-400 shrink-0" />
                    <span>{statusMsg}</span>
                  </motion.div>
                )}
                {errorMsg && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="p-3 bg-rose-950/25 border border-rose-900/50 text-rose-300 text-xs flex items-start gap-2 rounded-xl"
                  >
                    <Info className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-400" />
                    <div>
                      <p className="font-bold text-rose-200">Notice</p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-300">{errorMsg}</p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Submit Action */}
              <button
                type="submit"
                disabled={isProcessing}
                className="retro-button-navy w-full py-3 flex items-center justify-center gap-2 cursor-pointer shadow-sm active:translate-y-0 disabled:bg-zinc-800 disabled:text-zinc-500 disabled:border-zinc-800/60"
                id="process-capture-btn"
              >
                {isProcessing ? (
                  <>
                    <div className="w-4 h-4 border-2 border-zinc-300 border-t-transparent rounded-full animate-spin"></div>
                    Executing Smart Synthesis...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Structure &amp; Sync Evidence Item
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* Right Column (Academic Database Feed Panel) - 7/12 Cols */}
        <div className="lg:col-span-7 space-y-4 flex flex-col h-full">
          <div className="premium-card p-5 md:p-6 shadow-xl space-y-4 flex flex-col h-full">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-900 pb-3">
              <h2 className="font-sans text-zinc-200 font-bold text-base flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-400" />
                Evidence Ledger Index
                <span className="text-[11px] font-mono text-zinc-500 font-normal">
                  ({filteredRecords.length}
                  {filteredRecords.length !== records.length ? ` / ${records.length}` : ""})
                </span>
              </h2>

              <div className="flex items-center gap-1.5">
                {filteredRecords.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleExport("md")}
                      className="text-[10px] font-mono text-zinc-400 hover:text-zinc-100 bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-800 px-2.5 py-1 rounded-md inline-flex items-center gap-1 transition cursor-pointer"
                      title="Export filtered cards as Markdown"
                    >
                      <Download className="w-3 h-3" /> MD
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport("json")}
                      className="text-[10px] font-mono text-zinc-400 hover:text-zinc-100 bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-800 px-2.5 py-1 rounded-md inline-flex items-center gap-1 transition cursor-pointer"
                      title="Export filtered cards as JSON backup"
                    >
                      <Download className="w-3 h-3" /> JSON
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Filters / Search Bar */}
            <div className="space-y-4">
              <div className="relative">
                <input
                  id="feed-search-bar"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search arguments, evidence, categories, sources, or study remarks..."
                  className="w-full bg-[#18181F] border border-zinc-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-zinc-200 outline-none focus:bg-[#1E1E26] focus:border-blue-500/50 transition-all placeholder:text-zinc-500"
                />
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3.5 stroke-[2]" />
              </div>

              {/* Syllabus Predefined filters with counts */}
              <div className="space-y-1.5" id="predefined-categories-filter-tags">
                <div className="flex items-center gap-1 text-[11px] font-mono font-bold text-zinc-400 uppercase tracking-widest">
                  <Filter className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Research Category Filter</span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                  {PREDEFINED_CATEGORIES.map((cat) => {
                    const isActive = selectedCategoryFilter === cat;
                    const count = categoryCounts[cat] || 0;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() =>
                          setSelectedCategoryFilter(isActive ? null : cat)
                        }
                        className={`text-[10px] font-mono px-2.5 py-1 rounded-md border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                          isActive
                            ? "bg-blue-600 text-white border-blue-500 font-bold shadow-md"
                            : "bg-[#18181F] text-zinc-400 border-zinc-800/80 hover:border-zinc-700 hover:text-zinc-200"
                        }`}
                      >
                        <span>{cat}</span>
                        {count > 0 && (
                          <span
                            className={`px-1 rounded text-[9px] ${
                              isActive ? "bg-blue-500 text-white" : "bg-zinc-800 text-zinc-300"
                            }`}
                          >
                            {count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {selectedCategoryFilter && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategoryFilter(null)}
                      className="text-[10px] font-mono font-bold text-rose-400 border border-dashed border-rose-900/60 rounded-md px-2.5 py-1 bg-zinc-950 hover:bg-rose-950/30 transition cursor-pointer"
                    >
                      Clear Filter
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Scrollable List container */}
            <div className="flex-1 overflow-y-auto min-h-[30rem] max-h-[46rem] space-y-4 pr-1">
              <AnimatePresence>
                {filteredRecords.length === 0 ? (
                  <div className="border border-dashed border-zinc-800 rounded-2xl p-12 text-center bg-[#121216]/40 my-4">
                    <Database className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
                    <p className="text-sm font-serif font-bold text-zinc-300">
                      No structured citations available
                    </p>
                    <p className="text-xs text-zinc-500 mt-1 max-w-xs mx-auto">
                      Sourced clippings structured on the left workstation will appear here as
                      searchable, editable argument cards.
                    </p>
                  </div>
                ) : (
                  filteredRecords.map((rec) => {
                    const isEditing = editingId === rec.id;
                    const needsRetry =
                      !rec.syncResults ||
                      rec.syncResults.length === 0 ||
                      rec.syncResults.some((s) => s.status !== "success");
                    const isQuoteExpanded = Boolean(expandedQuoteIds[rec.id]);

                    return (
                      <motion.div
                        key={rec.id}
                        initial={{ opacity: 0, y: 15 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, x: -15 }}
                        className="bg-[#18181F] border border-zinc-800/70 rounded-xl p-4 shadow-sm hover:border-zinc-700 transition duration-200 space-y-3 block relative border-l-4 border-l-blue-500"
                      >
                        {/* Record header banner */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-900 pb-2.5 text-[11px] font-mono text-zinc-500">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="bg-blue-950/45 text-blue-300 border border-blue-900/60 px-2 py-0.5 text-[9px] font-bold rounded-md uppercase">
                              CARD #{rec.id.slice(-4)}
                            </span>
                            <span>{rec.timestamp}</span>
                            <span className="opacity-40 hidden sm:inline">•</span>
                            <span className="text-blue-400 font-bold hidden sm:inline">
                              {rec.modelUsed}
                            </span>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleRetrySync(rec)}
                              disabled={retryingId === rec.id}
                              className={`p-1.5 rounded-md transition cursor-pointer ${
                                needsRetry
                                  ? "text-amber-400 hover:bg-amber-950/40"
                                  : "text-zinc-500 hover:text-blue-400 hover:bg-zinc-900"
                              }`}
                              title={
                                needsRetry
                                  ? "Retry Sync to Google Docs"
                                  : "Push / Re-Sync Card to Google Docs"
                              }
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  retryingId === rec.id ? "animate-spin text-blue-400" : ""
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                isEditing ? cancelEditing() : startEditingRecord(rec)
                              }
                              className="p-1.5 text-zinc-500 hover:text-blue-400 hover:bg-zinc-900 rounded-md transition cursor-pointer"
                              title={isEditing ? "Cancel Edit" : "Edit Card & Category"}
                            >
                              {isEditing ? (
                                <X className="w-3.5 h-3.5" />
                              ) : (
                                <Pencil className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyText(rec.id, rec.formattedText)}
                              className="p-1.5 text-zinc-500 hover:text-blue-400 hover:bg-zinc-900 rounded-md transition cursor-pointer"
                              title="Copy Formatted Card"
                            >
                              {copiedId === rec.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500 stroke-[2.5]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRecord(rec.id)}
                              className="p-1.5 text-zinc-500 hover:text-rose-400 hover:bg-zinc-900 rounded-md transition cursor-pointer"
                              title="Delete Card"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Inline Editor vs Rendered Card */}
                        {isEditing ? (
                          <div className="space-y-3 bg-zinc-950/60 p-3.5 rounded-xl border border-zinc-800">
                            <div className="flex flex-col gap-1">
                              <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold">
                                Category
                              </label>
                              <select
                                value={editCategory}
                                onChange={(e) => setEditCategory(e.target.value)}
                                className="retro-input text-xs"
                              >
                                {PREDEFINED_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex flex-col gap-1">
                              <label className="text-[10px] font-mono text-zinc-400 uppercase font-bold">
                                Formatted Card Text
                              </label>
                              <textarea
                                rows={7}
                                value={editFormattedText}
                                onChange={(e) => setEditFormattedText(e.target.value)}
                                className="retro-textarea text-xs font-mono"
                              />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <input
                                type="text"
                                value={editSourceTitle}
                                onChange={(e) => setEditSourceTitle(e.target.value)}
                                placeholder="Source Title"
                                className="retro-input text-xs"
                              />
                              <input
                                type="text"
                                value={editSourceUrl}
                                onChange={(e) => setEditSourceUrl(e.target.value)}
                                placeholder="Source URL (https://...)"
                                className="retro-input text-xs"
                              />
                            </div>
                            <input
                              type="text"
                              value={editContext}
                              onChange={(e) => setEditContext(e.target.value)}
                              placeholder="Personal study remarks"
                              className="retro-input text-xs w-full"
                            />
                            <div className="flex justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={cancelEditing}
                                className="px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200 bg-zinc-900 border border-zinc-800 rounded-lg cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isSavingEdit}
                                onClick={() => handleSaveEdit(rec.id)}
                                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg cursor-pointer disabled:opacity-50"
                              >
                                {isSavingEdit ? "Saving..." : "Save Changes"}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">{renderFormattedCard(rec.formattedText)}</div>
                        )}

                        {/* Study Remarks & Original Quote Toggle */}
                        {!isEditing && (rec.context || rec.originalText) && (
                          <div className="space-y-2 pt-1">
                            {rec.context && (
                              <div className="text-[11px] bg-zinc-900/50 border border-zinc-800/80 rounded-lg px-3 py-2 text-zinc-300">
                                <span className="font-mono text-[9px] uppercase text-zinc-500 font-bold mr-2">
                                  Remarks:
                                </span>
                                {rec.context}
                              </div>
                            )}
                            {rec.originalText && (
                              <div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedQuoteIds((prev) => ({
                                      ...prev,
                                      [rec.id]: !prev[rec.id],
                                    }))
                                  }
                                  className="text-[10px] font-mono text-zinc-500 hover:text-zinc-300 inline-flex items-center gap-1 cursor-pointer transition"
                                >
                                  {isQuoteExpanded ? (
                                    <>
                                      <ChevronUp className="w-3 h-3" /> Hide Original Clipping
                                    </>
                                  ) : (
                                    <>
                                      <ChevronDown className="w-3 h-3" /> View Original Clipping
                                    </>
                                  )}
                                </button>
                                {isQuoteExpanded && (
                                  <div className="mt-1.5 p-2.5 bg-zinc-950/70 border border-zinc-800/60 rounded-lg text-[11px] text-zinc-400 leading-relaxed whitespace-pre-wrap">
                                    {rec.originalText}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Sync references and taxonomy */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-900/65">
                          <div className="flex items-center gap-1.5 flex-wrap max-w-[65%]">
                            <Hash className="w-3.5 h-3.5 text-zinc-500" />
                            <div className="flex flex-wrap gap-1">
                              {(rec.categories || []).map((c, i) => (
                                <span
                                  key={i}
                                  className="text-[9px] font-bold bg-blue-950/45 text-blue-300 px-2 py-0.5 rounded-md border border-blue-900/60 uppercase font-mono"
                                >
                                  {c}
                                </span>
                              ))}
                            </div>
                          </div>

                          {/* Google DOC Sync Badge pills */}
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {rec.syncResults && rec.syncResults.length > 0 ? (
                              rec.syncResults.map((sync, sIdx) => {
                                if (sync.status === "success") {
                                  return (
                                    <span
                                      key={sIdx}
                                      title={sync.details}
                                      className={`text-[9px] font-mono font-bold py-0.5 px-2 rounded-md flex items-center gap-1 shadow-xs ${
                                        sync.fallbackUsed
                                          ? "bg-amber-950/40 text-amber-300 border border-amber-800/50 cursor-help"
                                          : "bg-emerald-950/40 text-emerald-400 border border-emerald-900/50"
                                      }`}
                                    >
                                      {sync.fallbackUsed ? (
                                        <AlertTriangle className="w-2.5 h-2.5" />
                                      ) : (
                                        <Cloud className="w-2.5 h-2.5" />
                                      )}
                                      {sync.fallbackUsed
                                        ? `FALLBACK (${sync.matchedTabTitle || "Tab 1"})`
                                        : `SYNCED (${sync.matchedTabTitle || sync.category.split(" ")[0]})`}
                                    </span>
                                  );
                                } else if (sync.status === "failed") {
                                  return (
                                    <span
                                      key={sIdx}
                                      className="text-[9px] font-mono font-bold bg-rose-950/30 text-rose-300 border border-rose-900/50 py-0.5 px-2 rounded-md flex items-center gap-1 shadow-xs cursor-help"
                                      title={sync.details}
                                    >
                                      <Cloud className="w-2.5 h-2.5 text-rose-400" />
                                      SYNC ERROR
                                    </span>
                                  );
                                } else {
                                  return (
                                    <span
                                      key={sIdx}
                                      className="text-[9px] font-mono font-semibold bg-zinc-900/80 text-zinc-500 border border-zinc-800/60 py-0.5 px-2 rounded-md flex items-center"
                                      title={
                                        sync.details ||
                                        "Google Document credentials omitted. Cached in ledger only."
                                      }
                                    >
                                      LOCAL CARD
                                    </span>
                                  );
                                }
                              })
                            ) : (
                              <span className="text-[9px] font-mono font-semibold bg-zinc-900/80 text-zinc-500 border border-zinc-800/60 py-0.5 px-2 rounded-md">
                                LOCAL CARD
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Source Attribution bar (displays if title OR url is present) */}
                        {(rec.sourceTitle || rec.sourceUrl) && (
                          <div className="text-[10px] font-mono text-zinc-400 flex items-center justify-between gap-2 bg-[#121216] p-2 border border-zinc-800/60 rounded-lg mt-2 font-medium">
                            <span className="truncate flex items-center gap-1.5 text-zinc-400">
                              <span className="w-1.5 h-1.5 bg-blue-500 rounded-full shrink-0"></span>
                              {rec.sourceTitle ? `Source: ${rec.sourceTitle}` : rec.sourceUrl}
                            </span>
                            {rec.sourceUrl &&
                              (rec.sourceUrl.startsWith("http://") ||
                                rec.sourceUrl.startsWith("https://")) && (
                                <a
                                  href={rec.sourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-400 hover:text-blue-300 hover:underline flex items-center gap-0.5 shrink-0"
                                >
                                  Open Source <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              )}
                          </div>
                        )}
                      </motion.div>
                    );
                  })
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
