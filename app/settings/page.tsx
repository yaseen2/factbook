"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Save,
  Eye,
  EyeOff,
  CheckCircle,
  XCircle,
  Info,
  Sparkles,
  FileText,
  Chrome,
  Shield,
  AlertTriangle,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import {
  AVAILABLE_MODELS,
  DEFAULT_MODEL,
  DEFAULT_SYSTEM_PROMPT,
} from "@/lib/constants";

interface TabVerificationResult {
  documentTitle: string;
  tabs: string[];
  categoryMatches: Array<{
    category: string;
    matchedTab: string | null;
    fallbackUsed: boolean;
  }>;
}

export default function SettingsPage() {
  const [accessToken, setAccessToken] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [apiKeys, setApiKeys] = useState("");
  const [docId, setDocId] = useState("");
  const [serviceAccount, setServiceAccount] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");

  const [showToken, setShowToken] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [showSA, setShowSA] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "success" | "error">("idle");
  const [validationStatus, setValidationStatus] = useState<
    "idle" | "validating" | "valid" | "invalid"
  >("idle");
  const [validationMsg, setValidationMsg] = useState("");
  const [verificationData, setVerificationData] = useState<TabVerificationResult | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setAccessToken(localStorage.getItem("fb_token") || "");
      setModel(localStorage.getItem("fb_model") || DEFAULT_MODEL);
      setApiKeys(localStorage.getItem("fb_keys") || "");
      setDocId(localStorage.getItem("fb_doc_id") || "");
      setServiceAccount(localStorage.getItem("fb_sa") || "");
      setCustomPrompt(localStorage.getItem("fb_prompt") || "");
    }
  }, []);

  const handleSave = () => {
    setSaveStatus("saving");
    try {
      localStorage.setItem("fb_token", accessToken.trim());
      localStorage.setItem("fb_model", model);
      localStorage.setItem("fb_keys", apiKeys);
      localStorage.setItem("fb_doc_id", docId.trim());
      localStorage.setItem("fb_sa", serviceAccount);
      localStorage.setItem("fb_prompt", customPrompt);

      setSaveStatus("success");
      setTimeout(() => setSaveStatus("idle"), 3000);
    } catch {
      setSaveStatus("error");
      setTimeout(() => setSaveStatus("idle"), 3000);
    }
  };

  const handleValidateConnection = async () => {
    if (serviceAccount.trim()) {
      try {
        JSON.parse(serviceAccount);
      } catch {
        setValidationStatus("invalid");
        setValidationMsg("Google credentials input is not valid JSON.");
        setVerificationData(null);
        return;
      }
    }

    setValidationStatus("validating");
    setValidationMsg("");
    setVerificationData(null);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (accessToken.trim()) {
        headers["Authorization"] = `Bearer ${accessToken.trim()}`;
      }

      const res = await fetch("/api/capture", {
        method: "POST",
        headers,
        body: JSON.stringify({
          text: "VERIFY_INTEGRATION_TEST_DUMMY_CLIP_PING",
          settings: {
            googleDocId: docId.trim() || undefined,
            serviceAccount: serviceAccount.trim() || undefined,
          },
        }),
      });

      const data = await res.json();

      if (res.ok && data.success) {
        setValidationStatus("valid");
        setValidationMsg(
          `Connected to "${data.documentTitle || "Google Doc"}" (${(data.tabs || []).length} tab${
            (data.tabs || []).length === 1 ? "" : "s"
          } detected).`
        );
        if (data.tabs) {
          setVerificationData({
            documentTitle: data.documentTitle || "Google Doc",
            tabs: data.tabs || [],
            categoryMatches: data.categoryMatches || [],
          });
        }
      } else {
        setValidationStatus("invalid");
        setValidationMsg(
          data.error ||
            "Authentication failed. Verify your Access Token and ensure your Service Account email has 'Editor' permissions on your Doc."
        );
      }
    } catch (err: any) {
      setValidationStatus("invalid");
      setValidationMsg(`Connection check failed: ${err?.message || String(err)}`);
    }
  };

  const unmatchedCount =
    verificationData?.categoryMatches.filter((m) => m.fallbackUsed).length || 0;

  return (
    <main className="flex-1 min-h-screen bg-transparent text-zinc-200 pb-16">
      <div className="max-w-5xl mx-auto px-4 md:px-8 mt-8 space-y-6">
        {/* Navigation & Title Block */}
        <header className="premium-card p-5 md:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4 shadow-xl">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="p-3 bg-zinc-900/60 hover:bg-zinc-800 border border-zinc-800 rounded-xl text-zinc-300 transition-all hover:border-zinc-700 shadow-sm inline-flex items-center justify-center cursor-pointer"
              id="back-home-button"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <p className="text-[10px] font-mono font-bold text-blue-400 uppercase tracking-widest">
                Workspace Dashboard
              </p>
              <h1 className="text-xl md:text-2xl font-sans font-black text-white tracking-tight">
                System Settings
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleSave}
              disabled={saveStatus === "saving"}
              className="flex items-center gap-2 bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-semibold text-xs py-2.5 px-6 rounded-xl transition-all cursor-pointer shadow-md shadow-blue-500/10 disabled:bg-zinc-800 disabled:from-zinc-800 disabled:to-zinc-800 disabled:text-zinc-500"
              id="save-settings-btn"
            >
              <Save className="w-3.5 h-3.5" />
              {saveStatus === "saving" ? "Saving..." : "Save Config"}
            </button>
          </div>
        </header>

        {/* Saved Alert Banner */}
        <AnimatePresence>
          {saveStatus === "success" && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="flex items-center gap-3 p-4 bg-emerald-950/20 border border-emerald-900/50 rounded-2xl text-emerald-300 text-xs shadow-md border-l-4 border-l-emerald-500"
            >
              <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <p>System settings saved cleanly! Ready to capture and sync evidence.</p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Setup Panes - Two Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column (Primary Field Configuration) - 7 Cols */}
          <div className="lg:col-span-7 space-y-6">
            {/* Section 0: Workspace Access Protection */}
            <section className="premium-card p-5 md:p-6 space-y-4 shadow-lg">
              <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-emerald-400" />
                  <h2 className="text-sm font-mono font-bold text-white uppercase tracking-wider">
                    Workspace Access Token
                  </h2>
                </div>
                <span className="font-mono text-[9px] bg-emerald-950/40 text-emerald-400 border border-emerald-900/50 py-0.5 px-2 rounded-md font-bold uppercase tracking-wider">
                  RECOMMENDED
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label
                    className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider"
                    htmlFor="access-token"
                  >
                    API Access Token (Matches Server APP_ACCESS_TOKEN)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowToken(!showToken)}
                    className="flex items-center gap-1 text-[10px] font-mono text-zinc-500 hover:text-zinc-300 transition-all cursor-pointer"
                  >
                    {showToken ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" /> Hide
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" /> Show
                      </>
                    )}
                  </button>
                </div>
                <input
                  id="access-token"
                  type={showToken ? "text" : "password"}
                  autoComplete="new-password"
                  spellCheck={false}
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder="Paste your APP_ACCESS_TOKEN secret..."
                  className="w-full bg-[#18181F] border border-zinc-800 rounded-xl p-3 font-mono text-xs text-zinc-200 outline-none focus:border-blue-500/50 focus:bg-[#1E1E26] transition-all placeholder:text-zinc-600"
                />
                <div className="bg-emerald-950/15 border border-emerald-900/35 rounded-xl p-3 text-[11px] text-emerald-300/90 leading-relaxed mt-1">
                  <span className="font-semibold text-zinc-200 block mb-0.5">
                    Server-Managed Mode (Safest):
                  </span>
                  Keep Gemini API keys, Google Doc ID, and Service Account JSON in Vercel Environment
                  Variables, set <code className="font-mono text-emerald-300">APP_ACCESS_TOKEN</code>,
                  and only enter this token in Web Settings, Chrome Extension, and Android. You can leave
                  the override fields below blank.
                </div>
              </div>
            </section>

            {/* Section 1: AI Engine Configuration */}
            <section className="premium-card p-5 md:p-6 space-y-5 shadow-lg">
              <div className="flex items-center gap-2 border-b border-zinc-900 pb-3">
                <Sparkles className="w-4 h-4 text-blue-400" />
                <h2 className="text-sm font-mono font-bold text-white uppercase tracking-wider">
                  Gemini Academic Engine
                </h2>
              </div>

              <div className="space-y-4">
                {/* Dropdown for Model */}
                <div className="flex flex-col gap-1.5">
                  <label
                    className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider"
                    htmlFor="model-select"
                  >
                    Intelligence Model Selection
                  </label>
                  <select
                    id="model-select"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    className="w-full bg-[#18181F] border border-zinc-800 rounded-xl p-3 text-xs text-zinc-300 font-mono outline-none focus:border-blue-500/50 focus:bg-[#1E1E26] transition-all cursor-pointer"
                  >
                    {AVAILABLE_MODELS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10px] text-zinc-500 flex items-center gap-1.5 mt-0.5">
                    <span className="w-1.5 h-1.5 bg-blue-500/80 rounded-full shrink-0"></span>
                    3.5/3.6/3.8 Flash models provide fast, crisp academic structuring with low latency.
                  </p>
                </div>

                {/* Textarea for Multi Keys Fallback */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider"
                      htmlFor="api-keys"
                    >
                      Gemini API Key Fallback Stack (Optional Override — One per line)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowKeys(!showKeys)}
                      className="flex items-center gap-1 text-[10px] font-mono text-zinc-500 hover:text-zinc-300 transition-all cursor-pointer"
                    >
                      {showKeys ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" /> Hide stack
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" /> Show stack
                        </>
                      )}
                    </button>
                  </div>
                  <textarea
                    id="api-keys"
                    rows={3}
                    value={apiKeys}
                    onChange={(e) => setApiKeys(e.target.value)}
                    placeholder="Leave empty to use Vercel GEMINI_API_KEY, or paste override keys..."
                    className="w-full bg-[#18181F] border border-zinc-800 rounded-xl p-3 font-mono text-xs text-zinc-200 outline-none focus:border-blue-500/50 focus:bg-[#1E1E26] transition-all placeholder:text-zinc-600 leading-relaxed"
                    style={{ WebkitTextSecurity: showKeys ? "none" : "disc" } as React.CSSProperties}
                  />
                </div>

                {/* Custom Gemini Prompt Editor */}
                <div className="flex flex-col gap-1.5 pt-2">
                  <div className="flex items-center justify-between">
                    <label
                      className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider"
                      htmlFor="custom-prompt"
                    >
                      Custom Gemini System Prompt (Optional)
                    </label>
                    {customPrompt && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              "Restore the default CSS academic syllabus prompt? This clears your custom text."
                            )
                          ) {
                            setCustomPrompt("");
                          }
                        }}
                        className="text-[10px] font-mono font-bold text-blue-400 hover:text-blue-300 transition cursor-pointer"
                      >
                        Reset to Default
                      </button>
                    )}
                  </div>
                  <textarea
                    id="custom-prompt"
                    rows={6}
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder={`If blank, the default CSS syllabus prompt is active:\n\n${DEFAULT_SYSTEM_PROMPT}`}
                    className="w-full bg-[#18181F] border border-zinc-800 rounded-xl p-3 font-mono text-xs text-zinc-300 outline-none focus:border-blue-500/50 focus:bg-[#1E1E26] transition-all placeholder:text-zinc-600 leading-relaxed"
                  />
                  <div className="text-[10px] text-zinc-500 mt-0.5 leading-relaxed">
                    The 12 canonical CSS category names are now automatically preserved even when using
                    a custom prompt.
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Google Docs Sync Configuration */}
            <section className="premium-card p-5 md:p-6 space-y-5 shadow-lg">
              <div className="flex items-center justify-between border-b border-zinc-900 pb-3">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-400" />
                  <h2 className="text-sm font-mono font-bold text-white uppercase tracking-wider">
                    Google Docs Synchronization
                  </h2>
                </div>
                <span className="font-mono text-[9px] text-zinc-500 uppercase">
                  Optional Client Override
                </span>
              </div>

              <div className="space-y-4">
                {/* Doc ID Input */}
                <div className="flex flex-col gap-1.5">
                  <label
                    className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider"
                    htmlFor="doc-id"
                  >
                    Target Google Doc ID (Leave blank to use server GOOGLE_DOC_ID)
                  </label>
                  <input
                    id="doc-id"
                    type="text"
                    value={docId}
                    onChange={(e) => setDocId(e.target.value)}
                    placeholder="e.g. 1a2b3c4d5e6f7G8h9i..."
                    className="w-full bg-[#18181F] border border-zinc-800 rounded-xl p-3 font-mono text-xs text-zinc-200 outline-none focus:border-blue-500/50 focus:bg-[#1E1E26] transition-all placeholder:text-zinc-600"
                  />
                  <p className="text-[10px] text-zinc-500 leading-relaxed mt-0.5 flex gap-1 items-start">
                    <Info className="w-3.5 h-3.5 shrink-0 text-zinc-500 mt-0.5" />
                    <span>
                      Copy this string from your Google Doc URL: /d/<strong>[DOC_ID_HERE]</strong>/edit
                    </span>
                  </p>
                </div>

                {/* Service Account JSON Textarea */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider"
                      htmlFor="service-account"
                    >
                      Google Service Account JSON (Leave blank to use server credentials)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowSA(!showSA)}
                      className="flex items-center gap-1 text-[10px] font-mono text-zinc-500 hover:text-zinc-300 transition-all cursor-pointer"
                    >
                      {showSA ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" /> Hide JSON
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" /> Show JSON
                        </>
                      )}
                    </button>
                  </div>
                  <textarea
                    id="service-account"
                    rows={5}
                    value={serviceAccount}
                    onChange={(e) => setServiceAccount(e.target.value)}
                    placeholder='{ "type": "service_account", "project_id": "...", "private_key": "..." }'
                    className="w-full bg-[#18181F] border border-zinc-800 rounded-xl p-3 font-mono text-xs text-zinc-200 outline-none focus:border-blue-500/50 focus:bg-[#1E1E26] transition-all placeholder:text-zinc-600 leading-relaxed"
                    style={{ WebkitTextSecurity: showSA ? "none" : "disc" } as React.CSSProperties}
                  />
                  <p className="text-[10px] text-zinc-500 leading-relaxed flex gap-1 items-start mt-0.5">
                    <Info className="w-3.5 h-3.5 shrink-0 text-zinc-500 mt-0.5" />
                    <span>
                      Share your Google Doc as <strong>Editor</strong> with the service account email.
                    </span>
                  </p>
                </div>

                {/* Connection Validation */}
                <div className="border-t border-zinc-900 pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="text-[10px] text-zinc-500 max-w-sm leading-relaxed">
                    Verify auth token, Google Docs access, and inspect how all 12 CSS categories map
                    to your document tabs.
                  </div>
                  <button
                    type="button"
                    onClick={handleValidateConnection}
                    disabled={validationStatus === "validating"}
                    className="bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 hover:border-zinc-700 text-zinc-200 text-xs font-semibold py-2.5 px-4 rounded-xl shadow-sm transition-all flex items-center justify-center gap-1.5 disabled:bg-zinc-950 disabled:text-zinc-600 cursor-pointer shrink-0"
                    id="validate-doc-credentials-btn"
                  >
                    {validationStatus === "validating" ? (
                      <>
                        <div className="w-3 h-3 border-2 border-zinc-400 border-t-transparent rounded-full animate-spin"></div>
                        Testing Connection...
                      </>
                    ) : (
                      "Test Doc Connection"
                    )}
                  </button>
                </div>

                {/* Validation Status Badges */}
                <AnimatePresence mode="wait">
                  {validationStatus === "valid" && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="p-3.5 bg-emerald-950/20 border border-emerald-900/50 rounded-xl text-emerald-300 text-xs space-y-3"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                        <span className="font-medium">{validationMsg}</span>
                      </div>

                      {verificationData && verificationData.tabs.length > 0 && (
                        <div className="border-t border-emerald-900/40 pt-2.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono uppercase text-zinc-400 font-bold">
                              Detected Document Tabs
                            </span>
                            {unmatchedCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-400">
                                <AlertTriangle className="w-3 h-3" />
                                {unmatchedCount} categories using fallback tab
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {verificationData.tabs.map((tab, idx) => (
                              <span
                                key={idx}
                                className="text-[10px] font-mono bg-zinc-900/90 text-zinc-200 border border-zinc-800 px-2 py-0.5 rounded-md"
                              >
                                {tab}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  )}
                  {validationStatus === "invalid" && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="p-3 bg-rose-950/20 border border-rose-900/50 rounded-xl text-rose-300 text-xs flex items-center gap-2"
                    >
                      <XCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                      <span>{validationMsg}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </section>
          </div>

          {/* Right Column (Chrome Extension Guidelines) - 5 Cols */}
          <div className="lg:col-span-5 space-y-6">
            <section className="premium-card p-5 md:p-6 space-y-4 shadow-lg">
              <div className="flex items-center gap-2 border-b border-zinc-900 pb-3">
                <Chrome className="w-4 h-4 text-blue-400" />
                <h2 className="text-sm font-mono font-bold text-white uppercase tracking-wider">
                  Chrome / Edge Extension
                </h2>
              </div>

              <div className="text-xs text-zinc-400 space-y-3 leading-relaxed">
                <p>
                  Load the <strong>Manifest V3 Chrome Extension</strong> from your project files to
                  capture highlighted text in an instant Shadow DOM overlay without leaving your tab.
                </p>

                <div className="bg-[#18181F] p-4 border border-zinc-800/80 rounded-xl space-y-3.5">
                  <div className="space-y-1">
                    <span className="font-bold text-zinc-200 text-[10px] font-mono block">
                      1. LOAD OR RELOAD THE EXTENSION:
                    </span>
                    <ol className="list-decimal list-inside space-y-1.5 mt-2 text-[10.5px] text-zinc-400">
                      <li>
                        Open{" "}
                        <code className="bg-zinc-900 text-zinc-300 px-1 py-0.5 rounded font-mono text-[9px]">
                          chrome://extensions/
                        </code>{" "}
                        or{" "}
                        <code className="bg-zinc-900 text-zinc-300 px-1 py-0.5 rounded font-mono text-[9px]">
                          edge://extensions/
                        </code>
                      </li>
                      <li>
                        Enable <strong>Developer mode</strong> and click <strong>Load unpacked</strong>.
                      </li>
                      <li>
                        Select the{" "}
                        <code className="bg-zinc-900 text-zinc-300 px-1.5 py-0.5 rounded font-mono text-[9px]">
                          chrome-extension
                        </code>{" "}
                        folder (enable <em>Allow access to file URLs</em> for local PDFs).
                      </li>
                    </ol>
                  </div>

                  <div className="border-t border-zinc-800/80 pt-3 space-y-2">
                    <span className="font-bold text-zinc-200 text-[10px] font-mono block">
                      2. SYNC SETTINGS &amp; ACCESS TOKEN:
                    </span>
                    <ol
                      className="list-decimal list-inside space-y-1.5 text-[10.5px] text-zinc-400"
                      start={4}
                    >
                      <li>Save your Access Token and settings on this page first.</li>
                      <li>
                        Click the extension icon and press <strong>Sync Settings from Page</strong>.
                      </li>
                    </ol>
                  </div>

                  <div className="border-t border-zinc-800/80 pt-3 bg-zinc-950/30 p-3 rounded-lg border border-dashed border-zinc-800 space-y-1.5">
                    <span className="font-bold text-blue-400 text-[10.5px] font-mono block">
                      ZERO-INTERRUPTION SHORTCUTS:
                    </span>
                    <p className="text-[10.5px] text-zinc-400">
                      <kbd className="bg-zinc-900 border border-zinc-700 px-1.5 py-0.5 rounded text-zinc-200 font-mono text-[9.5px]">
                        Alt+Shift+Q
                      </kbd>{" "}
                      — <strong>Quick Capture (No Modal)</strong>: syncs highlighted text immediately in
                      the background with a subtle corner toast.
                    </p>
                    <p className="text-[10.5px] text-zinc-400">
                      <kbd className="bg-zinc-900 border border-zinc-700 px-1.5 py-0.5 rounded text-zinc-200 font-mono text-[9.5px]">
                        Alt+Shift+C
                      </kbd>{" "}
                      — <strong>Corner Card</strong>: opens an unblurred bottom-right card to add remarks
                      or choose a category, then closes instantly on{" "}
                      <kbd className="bg-zinc-900 border border-zinc-700 px-1 py-0.5 rounded text-zinc-200 font-mono text-[9px]">
                        Ctrl+Enter
                      </kbd>
                      .
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
