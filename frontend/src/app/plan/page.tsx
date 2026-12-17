"use client";

import { guestHeaders, rememberGuest } from "@/app/utils/sessionAccess";

import { useState } from "react";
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

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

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
  purpose: string;
  interests: string[];
  dietary: string[];
  cuisines: string[];
  mobility: string;
  walkingHours: number;
  accommodation: string;
  hiddenGems: boolean;
}

interface PlaceData {
  name: string;
  lat: number;
  lon: number;
  day: number;
  time: string;
  category: string;
  cost: number;
  cost_usd: number;
  currency: string;
  description: string;
}

interface BudgetBreakdown {
  accommodation: number;
  food: number;
  activities: number;
  transport: number;
  miscellaneous: number;
}

interface BudgetSummary {
  total_estimated: number;
  user_budget: number;
  currency: string;
  breakdown: BudgetBreakdown;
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
  const [refining, setRefining] = useState(false);
  const [loadingTools, setLoadingTools] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<ResultTab>("itinerary");

  // Structured data for Map / Budget / Photos
  const [places, setPlaces] = useState<PlaceData[]>([]);
  const [budgetSummary, setBudgetSummary] = useState<BudgetSummary | null>(null);
  const [extracting, setExtracting] = useState(false);

  const [form, setForm] = useState<FormData>({
    destination: "",
    origin: "",
    startDate: "",
    endDate: "",
    budget: "",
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

  // Extract structured data from itinerary markdown
  const extractStructuredData = async (itineraryText: string) => {
    setExtracting(true);
    try {
      const res = await fetch(`${API_URL}/api/extract-places`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...guestHeaders(sessionId) },
        body: JSON.stringify({
          itinerary: itineraryText,
          destination: form.destination,
          budget: form.budget,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setPlaces(data.places || []);
        setBudgetSummary(data.budget_summary || null);
      }
    } catch (err) {
      console.error("Failed to extract structured data:", err);
    } finally {
      setExtracting(false);
    }
  };

  // Poll for async task result from Django + Celery backend
  const pollForResult = async (taskId: string, sid: string) => {
    const POLL_INTERVAL = 2000;
    const MAX_POLLS = 90; // 3 minutes max
    let polls = 0;

    while (polls < MAX_POLLS) {
      await new Promise((r) => setTimeout(r, POLL_INTERVAL));
      polls++;

      try {
        const res = await fetch(`${API_URL}/api/tasks/${taskId}/`, { headers: guestHeaders(sid) });
        if (!res.ok) continue;

        const task = await res.json();

        if (task.status === "completed" && task.result) {
          setSessionId(sid);
          setItinerary(task.result.itinerary || "No itinerary was generated. Please try again.");
          setToolCalls(task.result.tool_calls || []);
          setStage("result");
          setActiveTab("itinerary");

          if (task.result.itinerary) {
            extractStructuredData(task.result.itinerary);
          }
          return;
        }

        if (task.status === "failed") {
          setItinerary(task.result?.itinerary || `## ⚠️ Agent Error\n\n${task.error || "Unknown error"}`);
          setStage("result");
          return;
        }

        // Still pending/running — update loading tools animation
        if (polls === 2) setLoadingTools(t => [...t, "📍 Finding attractions…"]);
        if (polls === 4) setLoadingTools(t => [...t, "💰 Converting currency…"]);
        if (polls === 6) setLoadingTools(t => [...t, "🔍 Searching the web…"]);
        if (polls === 8) setLoadingTools(t => [...t, "📚 Checking knowledge base…"]);
        if (polls === 12) setLoadingTools(t => [...t, "✨ Crafting your itinerary…"]);
      } catch {
        // Network error — keep polling
      }
    }

    setItinerary("## ⚠️ Timeout\n\nThe agent took too long to respond. Please try again.");
    setStage("result");
  };

  const handleSubmit = async () => {
    if (!form.destination || !form.origin || !form.startDate || !form.endDate || !form.budget) return;

    setStage("loading");
    setLoadingTools(["🌤️ Checking weather…", "🌍 Looking up destination…"]);

    try {
      const res = await fetch(`${API_URL}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...guestHeaders(sessionId) },
        body: JSON.stringify({
          destination: form.destination,
          origin: form.origin,
          start_date: form.startDate,
          end_date: form.endDate,
          budget: form.budget,
          duration: Math.max(1, Math.round(
            (new Date(form.endDate).getTime() - new Date(form.startDate).getTime()) / 86400000
          )),
          purpose: form.purpose,
          interests: form.interests,
          dietary_preferences: form.dietary,
          mobility_requirements: form.mobility,
          accommodation_type: form.accommodation,
          walking_tolerance: `${form.walkingHours} hours`,
          hidden_gems_preference: form.hiddenGems,
          cuisine_preferences: form.cuisines,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        setItinerary(`## ⚠️ Backend Error (${res.status})\n\n${errText}\n\nMake sure the Django server is running:\n\`\`\`\ncd backend && python manage.py runserver 0.0.0.0:8000\n\`\`\``);
        setStage("result");
        return;
      }

      const data = await res.json();
      // Backend returns {session_id, task_id, status: "pending"}
      // Poll for the result asynchronously
      rememberGuest(data.session_id, data.guest_token);
      await pollForResult(data.task_id, data.session_id);
    } catch (err) {
      setItinerary(`## ⚠️ Connection Error\n\nCould not connect to the backend at \`${API_URL}\`.\n\nMake sure the Django server is running:\n\`\`\`\ncd backend && python manage.py runserver 0.0.0.0:8000\n\`\`\``);
      setStage("result");
    }
  };

  const handleRefine = async () => {
    if (!feedback.trim() || !sessionId) return;
    setRefining(true);

    try {
      const res = await fetch(`${API_URL}/api/refine`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...guestHeaders(sessionId) },
        body: JSON.stringify({ session_id: sessionId, feedback }),
      });
      const data = await res.json();

      // Backend returns {session_id, task_id, status: "pending"}
      // Poll for the refined result
      const POLL_INTERVAL = 2000;
      const MAX_POLLS = 60;
      let polls = 0;

      while (polls < MAX_POLLS) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL));
        polls++;

        try {
          const taskRes = await fetch(`${API_URL}/api/tasks/${data.task_id}/`, { headers: guestHeaders(sessionId) });
          if (!taskRes.ok) continue;

          const task = await taskRes.json();

          if (task.status === "completed" && task.result) {
            setItinerary(task.result.itinerary || "No changes were made.");
            setToolCalls(task.result.tool_calls || []);
            setFeedback("");

            if (task.result.itinerary) {
              extractStructuredData(task.result.itinerary);
            }
            break;
          }

          if (task.status === "failed") {
            setItinerary(task.result?.itinerary || `## ⚠️ Refinement Error\n\n${task.error || "Unknown error"}`);
            break;
          }
        } catch {
          // Network error — keep polling
        }
      }
    } catch {
      // Silently handle
    } finally {
      setRefining(false);
    }
  };

  return (
    <>
      <Navbar />
      <main style={{ paddingTop: 96, minHeight: "100vh" }}>
        <div className="container">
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
                        value={form.endDate}
                        onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="input-label">Budget</label>
                      <input
                        className="input-field"
                        placeholder="e.g. $2,000 or ₹1,50,000"
                        value={form.budget}
                        onChange={(e) => setForm({ ...form, budget: e.target.value })}
                      />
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
                <button className="btn btn-primary btn-lg btn-full" onClick={handleSubmit}>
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
                    Our AI agents are gathering real-time data…
                  </p>
                </div>

                {/* Tool Activity Feed */}
                <div className="glass-card" style={{ width: "100%", maxWidth: 400 }}>
                  <div className="label-sm" style={{ color: "var(--secondary)", marginBottom: 16 }}>
                    Agent Activity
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
                      ["Budget", form.budget],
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
                <div className="tab-bar">
                  {TAB_CONFIG.map((tab) => (
                    <button
                      key={tab.key}
                      className={`tab-item ${activeTab === tab.key ? "active" : ""}`}
                      onClick={() => setActiveTab(tab.key)}
                    >
                      <span style={{ fontSize: 16 }}>{tab.icon}</span>
                      {tab.label}
                      {tab.key !== "itinerary" && extracting && (
                        <motion.span
                          animate={{ opacity: [1, 0.3, 1] }}
                          transition={{ repeat: Infinity, duration: 1 }}
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: "50%",
                            background: "var(--secondary)",
                            display: "inline-block",
                            marginLeft: 4,
                          }}
                        />
                      )}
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
                            <ItineraryMap places={places} destination={form.destination} />
                          ) : extracting ? (
                            <div className="glass-card" style={{ padding: 48, textAlign: "center" }}>
                              <motion.div
                                animate={{ rotate: 360 }}
                                transition={{ repeat: Infinity, duration: 1.5, ease: "linear" }}
                                style={{
                                  width: 40,
                                  height: 40,
                                  borderRadius: "50%",
                                  border: "3px solid var(--outline)",
                                  borderTopColor: "var(--primary)",
                                  margin: "0 auto 16px",
                                }}
                              />
                              <p className="body-md" style={{ color: "var(--muted)" }}>
                                Extracting locations from your itinerary…
                              </p>
                            </div>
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
                          ) : extracting ? (
                            <div className="glass-card" style={{ padding: 48, textAlign: "center" }}>
                              <motion.div
                                animate={{ rotate: 360 }}
                                transition={{ repeat: Infinity, duration: 1.5, ease: "linear" }}
                                style={{
                                  width: 40,
                                  height: 40,
                                  borderRadius: "50%",
                                  border: "3px solid var(--outline)",
                                  borderTopColor: "var(--primary)",
                                  margin: "0 auto 16px",
                                }}
                              />
                              <p className="body-md" style={{ color: "var(--muted)" }}>
                                Analyzing budget breakdown…
                              </p>
                            </div>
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
                        <PdfExport
                          destination={form.destination}
                          startDate={form.startDate}
                          endDate={form.endDate}
                          budget={form.budget}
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
                          AI Tools Used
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
                            <span style={{ color: "var(--secondary)" }}>✓</span>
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
                        disabled={refining}
                      >
                        {refining ? "Refining…" : "Refine ✨"}
                      </button>
                    </div>

                    {/* Actions */}
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        className="btn btn-ghost"
                        onClick={() => {
                          setStage("form");
                          setItinerary("");
                          setSessionId("");
                          setToolCalls([]);
                          setPlaces([]);
                          setBudgetSummary(null);
                          setActiveTab("itinerary");
                        }}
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
        onItineraryUpdated={(newItinerary) => {
          setItinerary(newItinerary);
          extractStructuredData(newItinerary);
        }}
      />
    </>
  );
}
