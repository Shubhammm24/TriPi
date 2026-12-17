"use client";

import { submit, watch, PlannerError, type Job, type Action } from "@/app/utils/plannerApi";

import type { PlaceData, BudgetSummary, PlanResult } from "@/types/itinerary";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import dynamic from "next/dynamic";
import Navbar from "@/app/components/Navbar";
import ReactMarkdown from "react-markdown";
import BudgetTracker from "@/app/components/BudgetTracker";
import PhotoPreview from "@/app/components/PhotoPreview";
import PdfExport from "@/app/components/PdfExport";
import VoiceInput from "@/app/components/VoiceInput";
import VoicePlayer from "@/app/components/VoicePlayer";
import VoiceChatPanel from "@/app/components/VoiceChatPanel";

// Dynamically import map to avoid SSR issues with Leaflet
const ItineraryMap = dynamic(() => import("@/app/components/ItineraryMap"), {
  ssr: false,
  loading: () => <div className="skeleton" style={{ height: 500, borderRadius: "var(--radius-lg)" }} />,
});

interface Trip {
  form: FormData;
  saved?: Job;
  active?: Job;
  chatSession?: string;
}

const storageKey = "tripi:planner:v1";
function persist(trip: Trip | null) {
  try {
    if (trip) sessionStorage.setItem(storageKey, JSON.stringify(trip));
    else sessionStorage.removeItem(storageKey);
  } catch { /* Storage is optional in private browsing. */ }
}

const EASE_CURVE = [0.4, 0, 0.2, 1] as const;

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [...EASE_CURVE] as [number, number, number, number] } },
};

const interestOptions = [
  "History & Culture", "Food & Dining", "Nature & Outdoors", "Shopping",
  "Art & Museums", "Nightlife", "Adventure Sports", "Wellness & Spa",
  "Photography", "Local Experiences",
];

const dietaryOptions = ["Vegetarian", "Vegan", "Halal", "Kosher", "Gluten-free"];

const cuisineOptions = ["Local", "Italian", "Japanese", "Indian", "Thai", "French", "Mediterranean", "Mexican"];

const purposeOptions = ["Leisure", "Business", "Adventure", "Cultural", "Relaxation"];

const accommodationOptions = ["Budget", "Mid-range", "Luxury", "Boutique", "Apartment/Airbnb"];

interface FormData {
  destination: string;
  origin: string;
  startDate: string;
  endDate: string;
  budget: string;
  currency: string;
  purpose: string;
  interests: string[];
  dietary: string[];
  cuisines: string[];
  mobility: string;
  walkingHours: number;
  accommodation: string;
  hiddenGems: boolean;
}

type Stage = "form" | "loading" | "result";
type ResultTab = "itinerary" | "map" | "budget" | "photos";

const TAB_CONFIG: { key: ResultTab; icon: string; label: string }[] = [
  { key: "itinerary", icon: "📋", label: "Itinerary" },
  { key: "map", icon: "🗺️", label: "Map" },
  { key: "budget", icon: "💰", label: "Budget" },
  { key: "photos", icon: "📸", label: "Photos" },
];

export default function PlanPage() {
  const [stage, setStage] = useState<Stage>("form");
  const [sessionId, setSessionId] = useState<string>("");
  const [itinerary, setItinerary] = useState<string>("");
  const [toolCalls, setToolCalls] = useState<string[]>([]);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(false);
  const [paused, setPaused] = useState(false);
  const [notice, setNotice] = useState("");
  const trip = useRef<Trip | null>(null);
  const controller = useRef<AbortController | null>(null);
  const [loadingTools, setLoadingTools] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<ResultTab>("itinerary");

  // Structured data for Map / Budget / Photos
  const [places, setPlaces] = useState<PlaceData[]>([]);
  const [budgetSummary, setBudgetSummary] = useState<BudgetSummary | null>(null);
  const [formError, setFormError] = useState("");
  const [dataError, setDataError] = useState("");

  const [form, setForm] = useState<FormData>({
    destination: "",
    origin: "",
    startDate: "",
    endDate: "",
    budget: "",
    currency: "USD",
    purpose: "Leisure",
    interests: [],
    dietary: [],
    cuisines: [],
    mobility: "No special requirements",
    walkingHours: 4,
    accommodation: "Mid-range",
    hiddenGems: false,
  });

  const toggleChip = (arr: string[], val: string): string[] =>
    arr.includes(val) ? arr.filter((v) => v !== val) : [...arr, val];

  const applyPlan = (result: PlanResult) => {
    setItinerary(result.itinerary);
    setToolCalls(result.sources?.length
      ? result.sources.map(source => source.tool.replaceAll("_", " ") + " - " + source.status)
      : result.tool_calls || []);
    setPlaces(result.structured_data?.places || []);
    setBudgetSummary(result.structured_data?.budget_summary || null);
    setDataError(result.extraction_error || "");
  };

  const run = async (action?: Action, body?: object) => {
    if (controller.current) throw new Error("Please wait for your current request.");
    const current = trip.current ?? { form };
    trip.current = current;
    const request = new AbortController();
    controller.current = request;
    const { signal } = request;
    setBusy(true);
    setPaused(false);
    setNotice("");
    let restoring = false;
    const progress = (message: string) => setLoadingTools([message]);
    const display = (job: Job, result: PlanResult) => {
      applyPlan(result);
      setSessionId(job.sessionId);
      setStage("result");
    };
    try {
      if (!action) {
        setForm(current.form);
        if (!itinerary && (current.saved || current.active?.action === "generate")) {
          setStage("loading");
          progress("Restoring your trip...");
        }
        if (current.saved && !itinerary) {
          setWatching(true);
          restoring = true;
          const previous = await watch(current.saved, signal, progress);
          signal.throwIfAborted();
          display(current.saved, previous);
          restoring = false;
        }
        if (!current.active) return "";
      } else {
        progress("Submitting your request...");
        current.form = form;
        const sid = action === "generate" ? undefined : sessionId || current.chatSession;
        const job = await submit(action, { ...body, session_id: sid }, { signal, sessionId: sid });
        signal.throwIfAborted();
        current.active = job;
        if (action === "chat") current.chatSession = job.sessionId;
        persist(current);
      }
      setWatching(true);
      const job = current.active;
      const result = await watch(job, signal, progress);
      signal.throwIfAborted();
      delete current.active;
      if (job.action === "chat") {
        persist(current);
        if (!action) setNotice(result.itinerary);
        return result.itinerary;
      }
      current.saved = job;
      persist(current);
      display(job, result);
      if (job.action === "refine" && body && "feedback" in body) {
        const submitted = body.feedback;
        setFeedback(value => value === submitted ? "" : value);
      }
      return "Your itinerary has been updated.";
    } catch (error) {
      if (signal.aborted) return "";
      const message = error instanceof Error ? error.message : "Planning failed. Please try again.";
      const resume = (restoring || !!current.active) && error instanceof PlannerError && error.transient;
      if (!resume) {
        delete current.active;
        if (restoring) {
          delete current.saved;
          delete current.chatSession;
        }
      }
      setStage(stage => stage === "loading" ? "form" : stage);
      persist(current);
      setPaused(resume);
      setNotice(message);
      if (action === "chat" || action === "refine") return message;
      return "";
    } finally {
      if (!signal.aborted) {
        controller.current = null;
        setBusy(false);
        setWatching(false);
      }
    }
  };

  const restore = useEffectEvent(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) return;
      const saved: Trip = JSON.parse(raw);
      if (!saved?.form || !Array.isArray(saved.form.interests)) return;
      trip.current = saved;
      void run();
    } catch { /* Ignore unavailable or damaged tab storage. */ }
  });

  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => { if (mounted) restore(); });
    return () => {
      mounted = false;
      controller.current?.abort();
      controller.current = null;
    };
  }, []);

  const pause = () => {
    controller.current?.abort();
    controller.current = null;
    setWatching(false);
    setBusy(false);
    setPaused(true);
    setNotice("Updates paused. The planner can still finish your request.");
    setStage(stage => stage === "loading" ? "form" : stage);
  };

  const startOver = () => {
    setWatching(false);
    controller.current?.abort();
    controller.current = null;
    trip.current = null;
    persist(null);
    setPaused(false);
    setBusy(false);
    setNotice("");
    setStage("form");
    setItinerary("");
    setSessionId("");
    setFeedback("");
    setToolCalls([]);
    setPlaces([]);
    setBudgetSummary(null);
    setActiveTab("itinerary");
  };

  const handleSubmit = async () => {
    setFormError("");
    if (busy || paused) return;
    if (!form.destination.trim() || !form.origin.trim() || !form.startDate || !form.endDate || !form.budget) {
      setFormError("Enter your origin, destination, dates and budget.");
      return;
    }
    const days = (Date.parse(form.endDate) - Date.parse(form.startDate)) / 86400000;
    if (days < 0 || days > 30) {
      setFormError("Choose an end date within 30 days of the start date.");
      return;
    }
    setDataError("");
    setStage("loading");
    setLoadingTools(["Submitting your trip..."]);

    await run("generate", {
      destination: form.destination,
      origin: form.origin,
      start_date: form.startDate,
      end_date: form.endDate,
      budget: form.budget,
      budget_currency: form.currency,
      purpose: form.purpose,
      interests: form.interests,
      dietary_preferences: form.dietary,
      mobility_requirements: form.mobility,
      accommodation_type: form.accommodation,
      walking_tolerance: `${form.walkingHours} hours`,
      hidden_gems_preference: form.hiddenGems,
      cuisine_preferences: form.cuisines,
    });
  };

  const handleRefine = async () => {
    if (!feedback.trim() || !sessionId || busy || paused) return;
    await run("refine", { feedback });
  };

  return (
    <>
      <Navbar />
      <main style={{ paddingTop: 96, minHeight: "100vh" }}>
        <div className="container">
          {notice && <p role="alert" style={{ whiteSpace: "pre-wrap" }}>{notice}</p>}
          {busy && stage !== "loading" && <p role="status">{loadingTools[0]}</p>}
          {watching && <button className="btn btn-ghost" onClick={pause}>Pause updates</button>}
          {paused && <>
            <button className="btn btn-primary" onClick={() => void run()}>Resume</button>
            {!itinerary && <button className="btn btn-ghost" onClick={startOver}>Start Over</button>}
          </>}
          <AnimatePresence mode="wait">
            {/* ═══════════════ FORM STAGE ═══════════════ */}
            {stage === "form" && (
              <motion.div
                key="form"
                initial="hidden"
                animate="visible"
                exit={{ opacity: 0, y: -20, transition: { duration: 0.3 } }}
                variants={fadeUp}
              >
                <div style={{ textAlign: "center", marginBottom: 48 }}>
                  <h1 className="display-sm gradient-text">Plan Your Trip</h1>
                  <p className="body-lg" style={{ color: "var(--muted)", marginTop: 12 }}>
                    Tell us about your dream trip and our AI agents will handle the rest.
                  </p>
                </div>

                {/* ── Card 1: Trip Essentials ── */}
                <div className="glass-card" style={{ marginBottom: 24 }}>
                  <div className="label-sm" style={{ color: "var(--primary)", marginBottom: 20 }}>
                    Trip Essentials
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                    <div>
                      <label className="input-label">Destination</label>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <input
                          className="input-field"
                          placeholder="e.g. Kyoto, Japan"
                          value={form.destination}
                          onChange={(e) => setForm({ ...form, destination: e.target.value })}
                          style={{ flex: 1 }}
                        />
                        <VoiceInput
                          compact
                          appendMode={false}
                          currentValue={form.destination}
                          onTranscript={(text) => setForm({ ...form, destination: text })}
                          tooltip="Speak your destination"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="input-label">Traveling From</label>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <input
                          className="input-field"
                          placeholder="e.g. New Delhi"
                          value={form.origin}
                          onChange={(e) => setForm({ ...form, origin: e.target.value })}
                          style={{ flex: 1 }}
                        />
                        <VoiceInput
                          compact
                          appendMode={false}
                          currentValue={form.origin}
                          onTranscript={(text) => setForm({ ...form, origin: text })}
                          tooltip="Speak your origin"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="input-label">Start Date</label>
                      <input
                        type="date"
                        className="input-field"
                        value={form.startDate}
                        onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="input-label">End Date</label>
                      <input
                        type="date"
                        className="input-field"
                        min={form.startDate}
                        value={form.endDate}
                        onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="input-label" htmlFor="trip-budget">Budget</label>
                      <div style={{ display: "flex", gap: 8 }}>
                        <select aria-label="Budget currency" className="input-field" style={{ width: 105 }}
                          value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })}>
                          {["USD", "INR", "EUR", "GBP", "JPY", "CAD", "AUD", "SGD", "AED", "CHF", "THB", "NZD"].map(code =>
                            <option key={code} value={code}>{code}</option>)}
                        </select>
                        <input id="trip-budget" className="input-field" inputMode="decimal" placeholder="2,000"
                          value={form.budget} onChange={e => setForm({ ...form, budget: e.target.value })} />
                      </div>
                    </div>
                    <div>
                      <label className="input-label">Purpose</label>
                      <select
                        className="input-field"
                        value={form.purpose}
                        onChange={(e) => setForm({ ...form, purpose: e.target.value })}
                      >
                        {purposeOptions.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* ── Card 2: Interests ── */}
                <div className="glass-card" style={{ marginBottom: 24 }}>
                  <div className="label-sm" style={{ color: "var(--primary)", marginBottom: 20 }}>
                    Your Interests
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                    {interestOptions.map((opt) => (
                      <button
                        key={opt}
                        className={`chip ${form.interests.includes(opt) ? "active" : ""}`}
                        onClick={() => setForm({ ...form, interests: toggleChip(form.interests, opt) })}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                  <div style={{ marginTop: 20 }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={form.hiddenGems}
                        onChange={(e) => setForm({ ...form, hiddenGems: e.target.checked })}
                        style={{ accentColor: "var(--primary)", width: 18, height: 18 }}
                      />
                      <span className="body-md" style={{ color: "var(--on-surface-variant)" }}>
                        Prefer hidden gems over tourist hotspots
                      </span>
                    </label>
                  </div>
                </div>

                {/* ── Card 3: Dietary & Mobility ── */}
                <div className="glass-card" style={{ marginBottom: 24 }}>
                  <div className="label-sm" style={{ color: "var(--primary)", marginBottom: 20 }}>
                    Dietary & Mobility
                  </div>
                  <div style={{ marginBottom: 20 }}>
                    <label className="input-label">Dietary Restrictions</label>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                      {dietaryOptions.map((opt) => (
                        <button
                          key={opt}
                          className={`chip ${form.dietary.includes(opt) ? "active" : ""}`}
                          onClick={() => setForm({ ...form, dietary: toggleChip(form.dietary, opt) })}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ marginBottom: 20 }}>
                    <label className="input-label">Cuisine Preferences</label>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                      {cuisineOptions.map((opt) => (
                        <button
                          key={opt}
                          className={`chip ${form.cuisines.includes(opt) ? "active" : ""}`}
                          onClick={() => setForm({ ...form, cuisines: toggleChip(form.cuisines, opt) })}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                    <div>
                      <label className="input-label">Walking Tolerance</label>
                      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 6 }}>
                        <input
                          type="range"
                          min={0}
                          max={12}
                          value={form.walkingHours}
                          onChange={(e) => setForm({ ...form, walkingHours: parseInt(e.target.value) })}
                          style={{ flex: 1, accentColor: "var(--primary)" }}
                        />
                        <span className="label-md" style={{ color: "var(--on-surface)", minWidth: 60, textAlign: "right" }}>
                          {form.walkingHours} hrs
                        </span>
                      </div>
                    </div>
                    <div>
                      <label className="input-label">Accommodation</label>
                      <select
                        className="input-field"
                        value={form.accommodation}
                        onChange={(e) => setForm({ ...form, accommodation: e.target.value })}
                      >
                        {accommodationOptions.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* ── Submit ── */}
                {formError && <p role="alert">{formError}</p>}
                <button className="btn btn-primary btn-lg btn-full" disabled={busy || paused} onClick={handleSubmit}>
                  ✨ Generate My Itinerary
                </button>
                <div style={{ height: 64 }} />
              </motion.div>
            )}

            {/* ═══════════════ LOADING STAGE ═══════════════ */}
            {stage === "loading" && (
              <motion.div
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: "60vh",
                  gap: 32,
                }}
              >
                {/* Spinner */}
                <div style={{ position: "relative", width: 80, height: 80 }}>
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 1.5, ease: "linear" }}
                    style={{
                      width: 80,
                      height: 80,
                      borderRadius: "50%",
                      border: "3px solid var(--outline)",
                      borderTopColor: "var(--primary)",
                    }}
                  />
                </div>

                <div style={{ textAlign: "center" }}>
                  <h2 className="headline-sm" style={{ marginBottom: 8 }}>
                    Crafting Your Itinerary
                  </h2>
                  <p className="body-md" style={{ color: "var(--muted)" }}>
                    You can refresh this tab to check on your trip.
                  </p>
                </div>

                {/* Tool Activity Feed */}
                <div className="glass-card" style={{ width: "100%", maxWidth: 400 }}>
                  <div className="label-sm" style={{ color: "var(--secondary)", marginBottom: 16 }}>
                    Planner status
                  </div>
                  {loadingTools.map((tool, i) => (
                    <motion.div
                      key={tool}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.1 }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "8px 0",
                        borderBottom: i < loadingTools.length - 1 ? "1px solid var(--outline-variant)" : "none",
                        fontSize: 14,
                        color: "var(--on-surface-variant)",
                      }}
                    >
                      <motion.span
                        animate={{ opacity: [1, 0.4, 1] }}
                        transition={{ repeat: Infinity, duration: 2 }}
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          background: "var(--secondary)",
                          display: "inline-block",
                        }}
                      />
                      {tool}
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            )}

            {/* ═══════════════ RESULT STAGE ═══════════════ */}
            {stage === "result" && (
              <motion.div
                key="result"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
              >
                {/* Header */}
                <div style={{ marginBottom: 24 }}>
                  <h1 className="display-sm gradient-text">
                    Your Trip to {form.destination}
                  </h1>
                  <p className="body-lg" style={{ color: "var(--muted)", marginTop: 8 }}>
                    {form.startDate} — {form.endDate} · {form.purpose}
                  </p>
                  {/* Chips */}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
                    {[
                      ["Budget", form.currency + " " + form.budget],
                      ["From", form.origin],
                      ["Stay", form.accommodation],
                      ["Walking", `${form.walkingHours} hrs/day`],
                    ].map(([label, value]) => (
                      <span key={label} className="chip">
                        {label}: <span className="chip-value">{value}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* ── Tab Bar ── */}
                <p role="status" className="body-md" style={{ marginBottom: 12 }}>
                  {dataError || (budgetSummary ? "Map locations and costs are AI estimates. Confirm details before booking." : "")}
                </p>
                <div className="tab-bar">
                  {TAB_CONFIG.map((tab) => (
                    <button
                      key={tab.key}
                      className={`tab-item ${activeTab === tab.key ? "active" : ""}`}
                      onClick={() => setActiveTab(tab.key)}
                    >
                      <span style={{ fontSize: 16 }}>{tab.icon}</span>
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 340px", gap: 24, alignItems: "start", marginTop: 24 }}>
                  {/* Left: Tab Content */}
                  <div>
                    <AnimatePresence mode="wait">
                      {/* ── Itinerary Tab ── */}
                      {activeTab === "itinerary" && (
                        <motion.div
                          key="tab-itinerary"
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          transition={{ duration: 0.25 }}
                          className="glass-card"
                          style={{ padding: 32, minHeight: 400 }}
                        >
                          <div
                            data-itinerary-content
                            style={{
                              fontFamily: "var(--font-body)",
                              fontSize: 15,
                              lineHeight: 1.8,
                              color: "var(--on-surface)",
                            }}
                          >
                            <ReactMarkdown
                              components={{
                                h1: ({ children }) => (
                                  <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 16, marginTop: 24, fontFamily: "var(--font-headline)", color: "var(--on-surface)" }}>
                                    {children}
                                  </h1>
                                ),
                                h2: ({ children }) => (
                                  <h2 style={{ fontSize: 20, fontWeight: 600, marginBottom: 12, marginTop: 28, fontFamily: "var(--font-headline)", color: "var(--primary)", borderBottom: "1px solid var(--outline-variant)", paddingBottom: 8 }}>
                                    {children}
                                  </h2>
                                ),
                                h3: ({ children }) => (
                                  <h3 style={{ fontSize: 17, fontWeight: 600, marginBottom: 8, marginTop: 20, fontFamily: "var(--font-headline)", color: "var(--on-surface)", background: "var(--surface-high)", padding: "10px 16px", borderRadius: "var(--radius-md)", borderLeft: "3px solid var(--primary)" }}>
                                    {children}
                                  </h3>
                                ),
                                p: ({ children }) => <p style={{ marginBottom: 12 }}>{children}</p>,
                                li: ({ children }) => (
                                  <li style={{ marginBottom: 6, paddingLeft: 4 }}>{children}</li>
                                ),
                                strong: ({ children }) => (
                                  <strong style={{ color: "var(--on-surface)", fontWeight: 600 }}>
                                    {children}
                                  </strong>
                                ),
                                em: ({ children }) => (
                                  <em style={{ color: "var(--secondary)", fontStyle: "italic" }}>
                                    {children}
                                  </em>
                                ),
                              }}
                            >
                              {itinerary}
                            </ReactMarkdown>
                          </div>
                        </motion.div>
                      )}

                      {/* ── Map Tab ── */}
                      {activeTab === "map" && (
                        <motion.div
                          key="tab-map"
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          transition={{ duration: 0.25 }}
                        >
                          {places.length > 0 ? (
                            <ItineraryMap key={JSON.stringify(places)} places={places} destination={form.destination} />
                          ) : (
                            <div className="glass-card" style={{ padding: 48, textAlign: "center" }}>
                              <div style={{ fontSize: 48, marginBottom: 16 }}>🗺️</div>
                              <h3 className="headline-sm" style={{ marginBottom: 8 }}>No Map Data</h3>
                              <p className="body-md" style={{ color: "var(--muted)" }}>
                                Location data could not be extracted. Try regenerating the itinerary.
                              </p>
                            </div>
                          )}
                        </motion.div>
                      )}

                      {/* ── Budget Tab ── */}
                      {activeTab === "budget" && (
                        <motion.div
                          key="tab-budget"
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          transition={{ duration: 0.25 }}
                        >
                          {budgetSummary && budgetSummary.total_estimated > 0 ? (
                            <BudgetTracker budget={budgetSummary} />
                          ) : (
                            <div className="glass-card" style={{ padding: 48, textAlign: "center" }}>
                              <div style={{ fontSize: 48, marginBottom: 16 }}>💰</div>
                              <h3 className="headline-sm" style={{ marginBottom: 8 }}>No Budget Data</h3>
                              <p className="body-md" style={{ color: "var(--muted)" }}>
                                Budget data could not be extracted. Try regenerating the itinerary.
                              </p>
                            </div>
                          )}
                        </motion.div>
                      )}

                      {/* ── Photos Tab ── */}
                      {activeTab === "photos" && (
                        <motion.div
                          key="tab-photos"
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -10 }}
                          transition={{ duration: 0.25 }}
                        >
                          <PhotoPreview places={places} destination={form.destination} />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Right: Side Panel */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    {/* Export Actions */}
                    <div className="glass-card">
                      <div className="label-sm" style={{ color: "var(--tertiary)", marginBottom: 12 }}>
                        Export & Share
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {activeTab !== "itinerary" && (
                          <div hidden>
                            <div data-export-content><ReactMarkdown>{itinerary}</ReactMarkdown></div>
                          </div>
                        )}
                        <PdfExport
                          destination={form.destination}
                          startDate={form.startDate}
                          endDate={form.endDate}
                          budget={form.currency + " " + form.budget}
                        />
                        <button
                          className="btn btn-secondary btn-full"
                          onClick={() => {
                            navigator.clipboard.writeText(itinerary);
                            alert("Itinerary copied to clipboard!");
                          }}
                        >
                          📋 Copy to Clipboard
                        </button>
                        {itinerary && <VoicePlayer markdown={itinerary} />}
                      </div>
                    </div>

                    {/* AI Activity */}
                    {toolCalls.length > 0 && (
                      <div className="glass-card">
                        <div className="label-sm" style={{ color: "var(--secondary)", marginBottom: 12 }}>
                          Data sources
                        </div>
                        {toolCalls.map((tool, i) => (
                          <div
                            key={i}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "6px 0",
                              fontSize: 13,
                              color: "var(--on-surface-variant)",
                            }}
                          >

                            {tool}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Refine */}
                    <div className="glass-card">
                      <div className="label-sm" style={{ color: "var(--primary)", marginBottom: 12 }}>
                        Refine Your Trip
                      </div>
                      <div style={{ position: "relative" }}>
                        <textarea
                          className="input-field"
                          placeholder="E.g. Add more outdoor activities, swap Day 2 lunch…"
                          value={feedback}
                          onChange={(e) => setFeedback(e.target.value)}
                          rows={3}
                          style={{ resize: "vertical", marginBottom: 12, paddingRight: 52 }}
                        />
                        <div style={{ position: "absolute", top: 8, right: 8 }}>
                          <VoiceInput
                            compact
                            appendMode
                            currentValue={feedback}
                            onTranscript={(text) => setFeedback(text)}
                            tooltip="Speak your refinement"
                          />
                        </div>
                      </div>
                      <button
                        className="btn btn-primary btn-full"
                        onClick={handleRefine}
                        disabled={busy || paused}
                      >
                        {busy ? "Refining…" : "Refine ✨"}
                      </button>
                    </div>

                    {/* Actions */}
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        className="btn btn-ghost"
                        onClick={startOver}
                        style={{ flex: 1 }}
                      >
                        ← Start Over
                      </button>
                    </div>
                  </div>
                </div>
                <div style={{ height: 64 }} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Voice Concierge Interactive Assistant */}
      <VoiceChatPanel
        sessionId={sessionId}
        destination={form.destination}
        itinerary={itinerary}
        key={sessionId}
        disabled={busy || paused}
        onRequest={run}
      />
    </>
  );
}
