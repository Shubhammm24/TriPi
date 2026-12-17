/**
 * Voice Concierge Response Parser & Cleaner
 *
 * Formats agent outputs specifically for the Hands-Free Voice Concierge:
 * 1. Strips unreadable markdown artifacts (*, #, **, ###, tables, raw URLs).
 * 2. Condenses long itineraries into structured, concise highlights.
 * 3. Keeps only the essential information (direct answers, top 3-4 bullets).
 * 4. Produces natural, pronounceable spoken text for Text-to-Speech (TTS).
 * 5. Leaves the main plan view output intact and untouched.
 */

export interface StructuredVoiceItem {
  type: "header" | "bullet" | "day" | "badge" | "tip" | "text";
  title?: string;
  content: string;
}

export interface ParsedVoiceResponse {
  /** Clean, parsed human-readable text for the voice chat bubble */
  displayText: string;
  /** Natural spoken text optimized for browser TTS */
  spokenText: string;
  /** Structured visual blocks (cards, pills, bullets) for clean rendering */
  structuredItems: StructuredVoiceItem[];
  /** Whether the response contained an updated full itinerary */
  hasItineraryUpdate: boolean;
  /** Full unmodified itinerary to pass to the main view if present */
  rawItinerary?: string;
}

/**
 * Strips raw markdown syntax characters (*, #, `, >, ~, etc.) from a string.
 */
export function stripMarkdownSymbols(text: string): string {
  if (!text) return "";

  return text
    // Remove code blocks
    .replace(/```[\s\S]*?```/g, "")
    // Remove inline code
    .replace(/`([^`]+)`/g, "$1")
    // Remove images
    .replace(/!\[.*?\]\(.*?\)/g, "")
    // Replace markdown links [label](url) with just label
    .replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1")
    // Remove header symbols (e.g. ### Header -> Header)
    .replace(/^#{1,6}\s+/gm, "")
    // Remove bold and italic syntax (***text***, **text**, *text*, _text_)
    .replace(/\*{1,3}([^*]+?)\*{1,3}/g, "$1")
    .replace(/_{1,3}([^_]+?)_{1,3}/g, "$1")
    // Remove strikethrough
    .replace(/~~(.*?)~~/g, "$1")
    // Remove markdown table divider rows (|---|---|)
    .replace(/^\s*\|?[\s-:]+\|[\s-:]+\|?.*$/gm, "")
    // Remove table pipes
    .replace(/^\s*\|\s*/gm, "")
    .replace(/\s*\|\s*$/gm, "")
    .replace(/\s*\|\s*/g, " · ")
    // Remove blockquote markers
    .replace(/^>\s+/gm, "")
    // Normalize list markers to clean bullets
    .replace(/^[\s]*[-*+]\s+/gm, "• ")
    // Remove horizontal rules
    .replace(/^[-*_]{3,}\s*$/gm, "")
    // Remove excess whitespace
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Converts symbols and shorthand to natural conversational spoken English.
 */
export function formatForSpeech(text: string): string {
  if (!text) return "";

  let spoken = stripMarkdownSymbols(text);

  // Convert currency symbols to spoken words
  spoken = spoken
    .replace(/\$\s*(\d+(?:,\d+)*(?:\.\d+)?)/g, "$1 dollars")
    .replace(/¥\s*(\d+(?:,\d+)*)/g, "$1 yen")
    .replace(/€\s*(\d+(?:,\d+)*(?:\.\d+)?)/g, "$1 euros")
    .replace(/£\s*(\d+(?:,\d+)*(?:\.\d+)?)/g, "$1 pounds")
    .replace(/₹\s*(\d+(?:,\d+)*)/g, "$1 rupees");

  // Remove bullet symbols so TTS doesn't say "bullet" or "dot"
  spoken = spoken.replace(/^[\s•\-\*]+\s*/gm, "");

  // Expand common shorthand
  spoken = spoken
    .replace(/~\s*(\d+)/g, "about $1")
    .replace(/\bapprox\.?\b/gi, "approximately")
    .replace(/\bvs\.?\b/gi, "versus")
    .replace(/\be\.g\.?\b/gi, "for example")
    .replace(/\bi\.e\.?\b/gi, "that is")
    .replace(/\bw\/\b/gi, "with")
    .replace(/\bw\/o\b/gi, "without")
    .replace(/\bmin\.?\b/gi, "minutes")
    .replace(/\bhr\.?\b/gi, "hours");

  // Remove parenthetical noise if it contains obscure numbers or codes
  spoken = spoken.replace(/\([A-Z]{3,4}\)/g, ""); // e.g. (NRT), (DXB)

  // Clean trailing punctuation and collapse spaces
  spoken = spoken
    .replace(/\s{2,}/g, " ")
    .replace(/([.!?])\s*\1+/g, "$1")
    .trim();

  // Cap speech duration for conversational naturalness (~400 characters max)
  if (spoken.length > 420) {
    const truncated = spoken.substring(0, 400);
    const lastPeriod = truncated.lastIndexOf(".");
    if (lastPeriod > 200) {
      spoken = truncated.substring(0, lastPeriod + 1);
    } else {
      spoken = truncated.trim() + ".";
    }
  }

  return spoken;
}

/**
 * Parses and condenses an itinerary markdown into a crisp voice summary.
 */
function condenseItineraryForVoice(
  rawText: string,
  destination?: string
): ParsedVoiceResponse {
  const clean = stripMarkdownSymbols(rawText);
  const items: StructuredVoiceItem[] = [];

  // Extract Destination title
  const titleMatch = rawText.match(/#\s+([^\n]+)/i);
  const destName = destination || (titleMatch ? titleMatch[1].replace(/itinerary/i, "").trim() : "Your Trip");

  items.push({
    type: "header",
    content: `✈️ ${destName.trim()} Highlights`,
  });

  // Extract Days: Match "Day 1:", "## Day 1", etc.
  const dayRegex = /(?:^|\n)\s*(?:##\s*)?Day\s*(\d+)[:\-]?\s*([^\n]*)/gi;
  const dayMatches = [...rawText.matchAll(dayRegex)];

  const daySummaries: { dayNum: string; text: string }[] = [];

  if (dayMatches.length > 0) {
    for (let i = 0; i < Math.min(dayMatches.length, 5); i++) {
      const match = dayMatches[i];
      const dayNum = match[1];
      const dayTitle = stripMarkdownSymbols(match[2] || "").trim();

      // Find text chunk between this day and next day
      const startIndex = match.index! + match[0].length;
      const nextMatch = dayMatches[i + 1];
      const endIndex = nextMatch ? nextMatch.index! : rawText.length;
      const dayBody = rawText.substring(startIndex, endIndex);

      // Extract 1-2 key activities (e.g. bold items or morning/afternoon highlights)
      const activityMatches = [
        ...dayBody.matchAll(/(?:\*{1,2}|-\s*\*{1,2})([A-Z0-9][^*:]{3,40})(?:\*{1,2}|:)/g),
      ];

      const keyPlaces: string[] = [];
      for (const act of activityMatches) {
        const place = act[1].replace(/morning|afternoon|evening|lunch|dinner|breakfast/gi, "").trim();
        if (place && place.length > 3 && !keyPlaces.includes(place)) {
          keyPlaces.push(place);
          if (keyPlaces.length >= 2) break;
        }
      }

      let summaryText = dayTitle;
      if (keyPlaces.length > 0) {
        summaryText = dayTitle ? `${dayTitle} — ${keyPlaces.join(", ")}` : keyPlaces.join(", ");
      } else if (!summaryText) {
        summaryText = "Explore top city attractions and local dining";
      }

      // Truncate overly long single lines
      if (summaryText.length > 90) {
        summaryText = summaryText.substring(0, 87) + "…";
      }

      daySummaries.push({ dayNum, text: summaryText });
      items.push({
        type: "day",
        title: `Day ${dayNum}`,
        content: summaryText,
      });
    }
  } else {
    // Fallback if Day regex doesn't match standard headers
    const lines = clean.split("\n").filter((l) => l.trim().length > 0).slice(0, 4);
    for (const l of lines) {
      items.push({ type: "bullet", content: l.trim() });
    }
  }

  // Extract budget snippet if present
  const budgetMatch = rawText.match(/(?:budget|cost|total)[^:\n]*:\s*([^\n,.]+)/i);
  if (budgetMatch) {
    const budgetClean = stripMarkdownSymbols(budgetMatch[1]).trim();
    if (budgetClean.length > 0 && budgetClean.length < 40) {
      items.push({
        type: "tip",
        title: "Estimated Budget",
        content: budgetClean,
      });
    }
  }

  // Add confirmation badge
  items.push({
    type: "badge",
    content: "🗺️ Full day-by-day plan & interactive map updated in your main view",
  });

  // Compose natural spoken audio summary
  const spokenIntro = `Here are your ${destName.trim()} highlights: `;
  const spokenDays = daySummaries
    .map((d) => `Day ${d.dayNum}, ${d.text.split("—")[0].trim()}`)
    .slice(0, 4)
    .join(". ");

  const spokenText = formatForSpeech(
    `${spokenIntro} ${spokenDays}. Your complete schedule and map are ready in your main view.`
  );

  const displayText = items.map((it) => (it.title ? `${it.title}: ${it.content}` : it.content)).join("\n");

  return {
    displayText,
    spokenText,
    structuredItems: items,
    hasItineraryUpdate: true,
    rawItinerary: rawText,
  };
}

/**
 * Main Entry Point: Parses any raw agent message for the Voice Concierge.
 * Ensures the response is readable, properly structured, and contains only essential points.
 */
export function parseVoiceConciergeResponse(
  rawText: string,
  destination?: string
): ParsedVoiceResponse {
  if (!rawText || !rawText.trim()) {
    return {
      displayText: "I've processed your travel request!",
      spokenText: "I've processed your travel request!",
      structuredItems: [{ type: "text", content: "I've processed your travel request!" }],
      hasItineraryUpdate: false,
    };
  }

  const trimmed = rawText.trim();

  // 1. Detect if this is a full itinerary
  const isFullItinerary =
    /#+\s+.*(?:itinerary|trip|plan)/i.test(trimmed) ||
    /##\s*Day\s*1\b/i.test(trimmed) ||
    /(?:^|\n)\s*Day\s*1\s*[:\-]/i.test(trimmed);

  if (isFullItinerary) {
    return condenseItineraryForVoice(trimmed, destination);
  }

  // 2. It's a conversational answer, refinement, recommendation, or advice
  const clean = stripMarkdownSymbols(trimmed);
  const items: StructuredVoiceItem[] = [];

  // Split into raw paragraphs / lines
  const paragraphs = clean
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  // If short (1-2 sentences), return directly
  if (paragraphs.length <= 1 && clean.length < 240) {
    const spoken = formatForSpeech(clean);
    return {
      displayText: clean,
      spokenText: spoken,
      structuredItems: [{ type: "text", content: clean }],
      hasItineraryUpdate: false,
    };
  }

  // Extract Title / Lead Sentence
  let leadText = paragraphs[0];
  // Remove common assistant boilerplate
  leadText = leadText
    .replace(/^(?:sure|certainly|absolutely|here is|here are|i would be happy to help)[^:.\n]*[:.]\s*/i, "")
    .trim();

  if (leadText) {
    items.push({
      type: "header",
      content: leadText,
    });
  }

  // Process remaining lines into structured points
  const bulletLines: string[] = [];
  for (let i = 1; i < paragraphs.length; i++) {
    const para = paragraphs[i];
    const lines = para.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);

    for (const line of lines) {
      // Check if it's a pro tip or note
      if (/^(?:pro tip|tip|note|local insight|keep in mind)[:\-]/i.test(line)) {
        items.push({
          type: "tip",
          content: line.replace(/^(?:pro tip|tip|note|local insight)[:\-]\s*/i, "").trim(),
        });
      } else {
        bulletLines.push(line.replace(/^[•\-\*\d.]+\s*/, ""));
      }
    }
  }

  // Limit to top 3-4 essential bullets for concise voice readability
  const maxBullets = bulletLines.slice(0, 4);
  for (const b of maxBullets) {
    if (!b) continue;
    // Check if it has a title like "Place Name: Description"
    const splitIndex = b.indexOf(":");
    if (splitIndex > 0 && splitIndex < 35) {
      items.push({
        type: "bullet",
        title: b.substring(0, splitIndex).trim(),
        content: b.substring(splitIndex + 1).trim(),
      });
    } else {
      items.push({
        type: "bullet",
        content: b,
      });
    }
  }

  // Create crisp spoken text for TTS
  const spokenBullets = maxBullets.map((b) => b.split(":")[0].trim()).join(", ");
  const spokenContent = `${leadText}. ${spokenBullets ? `Key highlights include: ${spokenBullets}.` : ""}`;
  const spokenText = formatForSpeech(spokenContent);

  const displayText = items.map((it) => (it.title ? `${it.title}: ${it.content}` : it.content)).join("\n");

  return {
    displayText,
    spokenText,
    structuredItems: items,
    hasItineraryUpdate: false,
  };
}
