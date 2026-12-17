<p align="center">
  <img src="https://img.shields.io/badge/TriPi-Agentic_AI_Travel_Planner-6C63FF?style=for-the-badge&logo=airplane&logoColor=white" alt="TriPi Badge" />
</p>

<h1 align="center">✈️ TriPi — Agentic AI Travel Planner</h1>

<p align="center">
  <strong>An autonomous, tool-calling AI agent that crafts hyper-personalized, live-data-backed travel itineraries with interactive maps, budget tracking, and voice interaction.</strong><br/>
  Built with <b>LangGraph</b> · <b>Google Gemini</b> · <b>Django REST Framework</b> · <b>Celery</b> · <b>PostgreSQL / SQLite</b> · <b>Next.js 16</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/python-3.10+-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.10+" />
  <img src="https://img.shields.io/badge/node-18+-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node 18+" />
  <img src="https://img.shields.io/badge/LangGraph-ReAct_Agent-FF6B6B?style=flat-square" alt="LangGraph" />
  <img src="https://img.shields.io/badge/Gemini_Flash-LLM-4285F4?style=flat-square&logo=google&logoColor=white" alt="Google Gemini" />
  <img src="https://img.shields.io/badge/Django-6.x_%2B_DRF-092E20?style=flat-square&logo=django&logoColor=white" alt="Django + DRF" />
  <img src="https://img.shields.io/badge/Next.js-16_%28App_Router%29-black?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/status-Active-success?style=flat-square" alt="Status Active" />
  <img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT License" />
</p>

---

## 📌 Table of Contents

- [🧠 What is TriPi?](#-what-is-tripi)
- [✨ Key Features](#-key-features)
- [🏗️ System Architecture](#️-system-architecture)
- [🚀 Quick Start & How to Run](#-quick-start--how-to-run)
  - [Prerequisites](#prerequisites)
  - [Option A: Local Development (Recommended)](#option-a-local-development-recommended)
  - [Option B: Containerized with Docker Compose](#option-b-containerized-with-docker-compose)
- [📁 Project Structure](#-project-structure)
- [🤖 How the Agent Works (ReAct Loop)](#-how-the-agent-works-react-loop)
- [🎙️ Voice Interaction (STT & TTS)](#️-voice-interaction-stt--tts)
- [🔧 REST API Reference](#-rest-api-reference)
- [⚙️ Environment Variables](#️-environment-variables)
- [🧪 Testing & Quality Assurance](#-testing--quality-assurance)
- [❓ Troubleshooting & FAQ](#-troubleshooting--faq)
- [📄 License](#-license)

---

## 🧠 What is TriPi?

TriPi is not a standard static chatbot. It is a **fully autonomous agentic AI system** that functions as an intelligent personal travel concierge. When provided with a destination, travel dates, budget, travel style, and dietary or mobility requirements, the agent:

1. **Autonomously Reasons & Chains Tools**: Selects relevant live data providers (weather, attractions, currency, local facts, search, knowledge base) dynamically using the ReAct (Reason + Act) pattern.
2. **Retrieves Real-Time Ground Truth**: Queries external APIs and a built-in ChromaDB RAG vector store for verified travel tips, current safety guidelines, and live currency rates.
3. **Synthesizes Complete Itineraries**: Generates comprehensive day-by-day itineraries featuring exact timings, transport recommendations, meal spots matching dietary needs, estimated budgets, and bad-weather indoor alternatives.
4. **Refines Iteratively with Conversational Memory**: Supports multi-turn chat using bounded replay of persisted conversation history — ask questions, swap activities, adjust budgets, or tailor plans dynamically.
5. **Interactive & Voice-Enabled**: Visualizes places on interactive Leaflet maps, breaks down budgets with dynamic donut charts, fetches real Unsplash destination photos, exports branded PDFs, and allows hands-free voice conversations with Speech-to-Text and Text-to-Speech.

---

## ✨ Key Features

| Feature | Category | Description |
|---|---|---|
| 🤖 **Autonomous ReAct Agent** | AI / Agentic | Powered by LangGraph and Google Gemini with dynamic tool selection and conversational state management. |
| 🎙️ **Voice AI (STT & TTS)** | Multimodal | Hands-free voice input (speech recognition) and natural speech output (voice player) supporting 8+ languages/accents. |
| 🌤️ **Live Weather Forecasts** | Real-Time Tool | Exact weather forecasts for travel dates via Open-Meteo to recommend outdoor vs. indoor activities. |
| 📍 **Smart Places Discovery** | Real-Time Tool | Discovers top attractions, monuments, restaurants, and hidden gems via OpenStreetMap & Overpass API. |
| 💰 **Live Currency Conversion** | Real-Time Tool | Real-time exchange rates via ExchangeRate-API with automatic conversions into destination currency. |
| 🌍 **Country & Travel Intel** | Real-Time Tool | Vital destination facts, languages, timezones, and emergency info via REST Countries API. |
| 📚 **RAG Knowledge Base** | Knowledge Retrieval | Curated guides (safety, packing lists, money-saving tips) embedded in ChromaDB with `models/gemini-embedding-001`. |
| 🔍 **Web Search Fallback** | Real-Time Tool | Live search via DuckDuckGo for festivals, temporary closures, and current travel advisories. |
| ✈️ **Flights & Hotels (Optional)**| External APIs | Integrated SerpApi (Google Flights) and Amadeus API for real flight pricing and hotel accommodations. |
| 🗺️ **Interactive Leaflet Map** | UI / Visualization | Day-by-day color-coded route markers, coordinates extraction, and custom popup details. |
| 💸 **Budget Tracker** | UI / Analytics | Visual SVG donut chart and spending category breakdown (Stay, Food, Activities, Transport). |
| 📸 **Destination Photo Gallery** | Media | Unsplash image integration with high-resolution lightbox previews. |
| 📄 **One-Click PDF Export** | Utility | Clean client-side export to formatted, printable A4 PDF itineraries with cover styling. |
| 🎨 **Hyper-Spectral Design** | UI / UX | Glassmorphism interface, light/dark themes, responsive layouts, and fluid Framer Motion animations. |

---

## 🏗️ System Architecture

```
┌────────────────────────────────────────────────────────────────────────────┐
│                            FRONTEND (Next.js 16)                           │
│  Landing Page  ·  Preferences Form  ·  Itinerary View  ·  Voice & Chat UI  │
│      React Leaflet Map  ·  Budget Donut  ·  PDF Export  ·  Framer Motion   │
│            Web Speech API (STT & TTS Voice Engine)                         │
└─────────────────────────────────────┬──────────────────────────────────────┘
                                      │  REST API (JSON over HTTP)
                                      ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                      BACKEND (Django REST Framework)                       │
│                                                                            │
│  POST /api/generate   ─── Dispatches async agent task (Returns 202)        │
│  POST /api/refine     ─── Refines itinerary using session thread           │
│  POST /api/chat       ─── Conversational agent chat with thread memory     │
│  GET  /api/tasks/{id} ─── Task status polling endpoint                     │
│  GET  /api/voice-config ─ Supported languages & speech configuration       │
│  POST /api/extract-places ─ Extracts coordinates & POIs for Leaflet map    │
│  GET  /api/unsplash   ─── Destination photo proxy                          │
│  GET  /health         ─── Healthcheck probe                                │
│                                                                            │
│  • Storage: SQLite (Zero-setup Dev) or PostgreSQL (Production)             │
│  • Task Execution: Celery Eager (In-memory Dev) or Redis Worker (Prod)     │
└─────────────────────────────────────┬──────────────────────────────────────┘
                                      │
                         ┌────────────┴────────────┐
                         ▼                         ▼
┌──────────────────────────────────┐     ┌──────────────────────────────────┐
│      CELERY WORKER (Optional)    │     │      LANGGRAPH ReAct AGENT       │
│   (For background scaling with   │     │  (Google Gemini 3.8 / 2.5 Flash) │
│    Redis message broker)         │     │                                  │
│                                  │     │  State Loop:                     │
│  - Executes 30-60s agent jobs    │◄────┤  Reason ──► Act ──► Observe      │
│  - Updates DB task & session     │     │                                  │
│  - Handles retry & timeouts      │     │  Memory: database history       │
└──────────────────────────────────┘     └─────────────────┬────────────────┘
                                                           │
                      ┌────────────────────────────────────┴────────────────────────────────────┐
                      ▼                                                                         ▼
┌───────────────────────────────────────────────┐                     ┌───────────────────────────────────────────────┐
│               LIVE TOOL LAYER                 │                     │             KNOWLEDGE LAYER (RAG)             │
│  • Open-Meteo (Weather forecasts)             │                     │  • ChromaDB Vector Store                      │
│  • REST Countries (Destination facts)         │                     │  • Google Gemini Embeddings                   │
│  • Overpass / OpenStreetMap (Places & POIs)   │                     │  • Curated Markdown Guides:                   │
│  • ExchangeRate-API (Currency conversions)    │                     │    - Safety & Scam Advisories                 │
│  • DuckDuckGo (Live web search fallback)      │                     │    - Packing Checklists & Tips                │
│  • SerpApi / Amadeus (Flights & Hotels)       │                     │    - Budget Travel Hacks                      │
└───────────────────────────────────────────────┘                     └───────────────────────────────────────────────┘
```

### Why Django REST Framework + Celery?
- **Separation of Concerns**: Generating a comprehensive 5-day trip with 8+ external API calls takes 20-40 seconds. A synchronous web server would block worker threads. Django returns an immediate `202 Accepted` with a `task_id`, allowing the client to poll without timing out.
- **Graceful Local Fallback**: In development, Celery runs in eager (in-memory) mode and Django uses SQLite, meaning **no Docker, PostgreSQL, or Redis installation is required to run the project locally**.
- **Admin Dashboard**: Inspect sessions, itineraries, prompt history, and task statuses directly via Django's built-in `/admin/`.

---

## 🚀 Quick Start & How to Run

### Prerequisites

Ensure the following are installed on your machine:
- **Python 3.10+** — [Download Python](https://www.python.org/downloads/)
- **Node.js 18+ & npm** — [Download Node.js](https://nodejs.org/)
- **Google Gemini API Key** (Free) — [Get a Gemini API Key](https://aistudio.google.com/apikey)

---

### Option A: Local Development (Recommended)

Run TriPi natively on your computer in minutes with **zero database configuration** (uses SQLite + In-Memory Celery).

#### 1. Clone & Enter the Directory
```bash
git clone https://github.com/Shubhammm24/TriPi.git
cd TriPi
```

#### 2. Configure Environment Variables
Create a `.env` file in the project root:
```bash
# Windows (PowerShell)
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

Open `.env` and add your Google Gemini API key:
```env
GOOGLE_API_KEY=your_gemini_api_key_here
```
*(Optional keys like `SERPAPI_API_KEY`, `AMADEUS_API_KEY`, and `UNSPLASH_ACCESS_KEY` can be left blank initially — the core planner runs with `GOOGLE_API_KEY`.)*

#### 3. Backend Setup

**Create and activate a virtual environment:**
```bash
# Windows
python -m venv venv
venv\Scripts\activate

# macOS / Linux
python3 -m venv venv
source venv/bin/activate
```

**Install dependencies:**
```bash
pip install -r requirements.txt
```

**Run database migrations:**
```bash
python backend/manage.py migrate
```

**(Optional) Ingest RAG Knowledge Base:**
Embed the curated travel safety, packing, and budget guides into ChromaDB:
```bash
python -m rag.ingest
```

**Start the Django Backend Server:**
```bash
python backend/manage.py runserver 8000
```
> 🟢 **Backend running at:** [http://127.0.0.1:8000](http://127.0.0.1:8000)  
> 🔍 **Health check:** [http://127.0.0.1:8000/health](http://127.0.0.1:8000/health)  
> 🛡️ **Django Admin:** [http://127.0.0.1:8000/admin](http://127.0.0.1:8000/admin)  

---

#### 4. Frontend Setup

Open a **separate terminal window**:

```bash
cd frontend

# Install Node modules
npm install

# Start Next.js development server
npm run dev
```

> 🟢 **Frontend running at:** [http://localhost:3000](http://localhost:3000)

---

#### 5. Open the Application
1. Open your browser and navigate to **`http://localhost:3000`**.
2. Click **"Start Planning"** to enter your trip destination, dates, budget, and travel preferences.
3. Click **"Generate Itinerary"** — the agent will execute real-time tools and generate your schedule.
4. Interact with the **interactive map**, **budget tracker**, **photo preview**, or use the **voice / chat panel** to refine!

After the planner accepts a request, you can refresh the same tab to reconnect.
TriPi stores the form, task references and guest credentials in session storage.
**Pause updates** stops checking for results while the server continues working.
**Resume** checks the existing job without submitting it again. **Start Over**
forgets the current trip reference. Closing the tab or blocking browser storage
can prevent recovery. Failed refinements leave the last successful plan available.


---

### Option B: Containerized with Docker Compose

To run the containerized stack (additional deployment hardening is still required) including **PostgreSQL**, **Redis**, **Celery Worker**, **Django Backend**, and **Next.js Frontend**:

```bash
# Ensure Docker Desktop is installed and running
docker compose up --build -d
```

- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:8000`
- Check logs: `docker compose logs -f`
- Stop containers: `docker compose down`

---

## 📁 Project Structure

```
TriPi/
├── agent/                          # LangGraph ReAct Autonomous Agent
│   ├── graph.py                    #   Agent builder: wires Gemini LLM + tools + database context
│   ├── prompts.py                  #   System prompts & synthesis templates
│   ├── state.py                    #   Pydantic state schemas (AgentState, TripRequest)
│   └── callbacks.py                #   Real-time activity callbacks for UI tracking
│
├── backend/                        # Django REST Framework Backend
│   ├── manage.py                   #   Django management script
│   ├── tripi_project/              #   Root configuration
│   │   ├── settings.py             #     Database & Celery auto-fallback configuration
│   │   ├── urls.py                 #     Root routing (/api/, /admin/, /health)
│   │   ├── wsgi.py                 #     WSGI entry point for Gunicorn
│   │   └── celery.py               #     Celery broker & task app initialization
│   ├── trips/                      #   Trip planning application
│   │   ├── models.py               #     Session, TripPreferences, Itinerary, Message, AgentTask
│   │   ├── views.py                #     Generate, Refine, Chat, Tasks, VoiceConfig, Places
│   │   ├── serializers.py          #     DRF request/response validation schemas
│   │   ├── tasks.py                #     Celery async task running LangGraph agent
│   │   ├── admin.py                #     Django admin inspection dashboards
│   │   └── urls.py                 #     Trip endpoint routes
│   └── accounts/                   #   User authentication application
│       ├── models.py               #     CustomUser model
│       └── urls.py                 #     JWT login, register, token refresh
│
├── frontend/                       # Next.js 16 Web Application (App Router)
│   ├── package.json                #   Frontend dependencies & scripts
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx            #   Landing hero page with feature highlights
│   │   │   ├── plan/page.tsx       #   Main planning console (Form ➔ Itinerary ➔ Chat)
│   │   │   ├── layout.tsx          #   Root HTML layout & theme wrapper
│   │   │   ├── globals.css         #   Glassmorphism CSS design system & tokens
│   │   │   ├── components/         #   UI Components:
│   │   │   │   ├── Navbar.tsx      #     Navigation bar with dark/light mode toggle
│   │   │   │   ├── ItineraryMap.tsx#     Leaflet.js map with color-coded day markers
│   │   │   │   ├── BudgetTracker.tsx#    SVG category donut chart & cost analytics
│   │   │   │   ├── PhotoPreview.tsx#     Unsplash destination gallery & lightbox
│   │   │   │   ├── PdfExport.tsx   #     Client-side formatted A4 PDF exporter
│   │   │   │   ├── VoiceChatPanel.tsx#   Conversational voice interface panel
│   │   │   │   ├── VoiceInput.tsx  #     Microphone recording button & speech recognition
│   │   │   │   ├── VoicePlayer.tsx #     TTS audio playback with play/pause/rate controls
│   │   │   │   └── VoiceSettings.tsx#    Voice selection, pitch, rate, language dialog
│   │   │   └── hooks/              #   Custom React Hooks:
│   │   │       ├── useVoice.ts     #     SpeechRecognition lifecycle & transcription
│   │   │       ├── useTTS.ts       #     SpeechSynthesis speech audio synthesizer
│   │   │       └── useVoiceSettings.ts#  User voice preferences persistence
│   │   └── types/
│   │       └── speech.d.ts         #   TypeScript declarations for Web Speech API
│
├── rag/                            # Retrieval-Augmented Generation Layer
│   ├── data/                       #   Curated Markdown guides
│   │   ├── safety_tips.md          #     Emergency guidelines, scams, local advice
│   │   ├── packing_guides.md       #     Checklists by climate and duration
│   │   └── budget_tips.md          #     Money-saving, transport hacks, dining tips
│   ├── ingest.py                   #   Document loader, splitter, and vector embedder
│   └── store.py                    #   Persistent ChromaDB vector store interface
│
├── tools/                          # Agent Tools (LangChain @tool definitions)
│   ├── weather.py                  #   Open-Meteo live weather forecasts
│   ├── places.py                   #   Overpass / OpenStreetMap attraction discovery
│   ├── destination.py              #   REST Countries country intelligence
│   ├── currency.py                 #   ExchangeRate-API live conversions
│   ├── knowledge.py                #   ChromaDB RAG semantic search
│   ├── web_search.py               #   DuckDuckGo search fallback
│   ├── flights.py                  #   (Optional) SerpApi / Google Flights
│   └── hotels.py                   #   (Optional) Amadeus hotel accommodation
│
├── utils/                          # Supporting utilities & legacy reference
├── Dockerfile.backend              # Production container for Django & Celery
├── Dockerfile.frontend             # Production container for Next.js
├── docker-compose.yml              # Multi-container orchestration (DB, Redis, Worker, Web)
├── requirements.txt                # Python backend dependencies
└── README.md                       # Complete project documentation
```

---

## 🤖 How the Agent Works (ReAct Loop)

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Frontend as Next.js Frontend
    participant API as Django REST API
    participant Agent as LangGraph Agent
    participant Tools as Live Tools / RAG
    participant LLM as Google Gemini

    User->>Frontend: Submits Destination & Preferences
    Frontend->>API: POST /api/generate
    API-->>Frontend: 202 Accepted {task_id, session_id}
    API->>Agent: Dispatches Task (Celery)
    
    loop ReAct Loop
        Agent->>LLM: Prompt + Conversation State
        LLM-->>Agent: Action: Call Tool (e.g. weather_lookup, places_search)
        Agent->>Tools: Execute Tool Request
        Tools-->>Agent: Live Observation Data
    end

    Agent->>LLM: Synthesize Comprehensive Itinerary
    LLM-->>Agent: Final Structured Markdown Plan
    Agent->>API: Persist Itinerary & Mark Task Completed

    loop Polling
        Frontend->>API: GET /api/tasks/{task_id}/
        API-->>Frontend: {status: "completed", itinerary: "..."}
    end

    Frontend-->>User: Renders Itinerary, Map Markers & Budget Chart
```

### The ReAct Pattern
- **Reason**: The agent evaluates what information is still missing to build an ideal schedule (e.g., "I need the forecast for Kyoto between Oct 10-15 and top vegetarian ramen spots").
- **Act**: Executes relevant LangChain tools (`weather_lookup`, `places_search`, `currency_convert`).
- **Observe**: Analyzes tool outputs (e.g., "Rain is forecast on Day 2; I will schedule indoor museums instead of bamboo grove hikes").
- **Synthesize**: Combines all live facts into a structured, chronologically sequenced trip plan.

---

## 🎙️ Voice Interaction (STT & TTS)

TriPi features built-in voice assistance powered by the **Web Speech API**:

1. **Speech-to-Text (Voice Input)**:
   - Click the microphone button in the chat panel to speak your questions or refinement prompts (e.g., *"Can you swap day 3 dinner with an outdoor food market?"*).
   - Real-time speech recognition displays live transcription before sending.
2. **Text-to-Speech (Voice Playback)**:
   - Listen to the agent read out the full itinerary or chat responses aloud.
   - Includes controls for play, pause, resume, stop, and playback speed adjustments.
3. **Multilingual & Accent Support**:
   - Customizable voice settings for **English (US, UK, India)**, **Spanish**, **French**, **German**, **Japanese**, and **Hindi**.

---

## 🔧 REST API Reference

### 1. `POST /api/generate`
Dispatches an asynchronous trip generation task.

**Request:**
```json
{
  "destination": "Tokyo",
  "origin": "San Francisco",
  "duration": 5,
  "start_date": "2027-11-01",
  "end_date": "2027-11-06",
  "budget": "3500",
  "budget_currency": "USD",
  "purpose": "Leisure & Culture",
  "interests": ["Food & Dining", "Historic Temples", "Anime & Tech"],
  "dietary_preferences": ["Vegetarian"],
  "accommodation_type": "Boutique Hotel",
  "walking_tolerance": "High",
  "hidden_gems_preference": true
}
```
**Response (202 Accepted):**
```json
{
  "session_id": "7b36f014-9964-4e78-98e8-6e542d8cae29",
  "task_id": "d8e3ab42-4f81-432b-8a19-9436ea3a58e3",
  "status": "queued"
}
```

---

### 2. `GET /api/tasks/{task_id}/`
Polls the execution status of an agent run.

**Response (In Progress):**
```json
{
  "task_id": "d8e3ab42-4f81-432b-8a19-9436ea3a58e3",
  "status": "running"
}
```

**Response (Completed):**
```json
{
  "task_id": "d8e3ab42-4f81-432b-8a19-9436ea3a58e3",
  "status": "completed",
  "result": {
    "itinerary": "# 5-Day Tokyo Adventure\n\n## Day 1: Arrival & Shibuya...",
    "tool_calls": ["weather_lookup", "destination_info", "places_search", "currency_convert"]
  }
}
```

---

### 3. `POST /api/chat`
Conversational follow-up and refinement using LangGraph thread memory.

**Request:**
```json
{
  "session_id": "7b36f014-9964-4e78-98e8-6e542d8cae29",
  "message": "Which subway pass should I buy at Haneda airport for this trip?"
}
```

---

### 4. `POST /api/extract-places`
Extracts structured locations (names, categories, latitude/longitude coordinates) from markdown itineraries to render Leaflet map pins.

---

### 5. `GET /api/voice-config`
Returns available speech-to-text and text-to-speech configurations, language codes, and active voice engines.

---

### 6. `GET /health`
Liveness check probe.
```json
{
  "status": "ok",
  "agent": "TriPi v2.0 (Django)"
}
```

---

## ⚙️ Environment Variables

Configure these keys in your `.env` file at the root of the project:

| Variable | Required | Default | Description |
|---|---|---|---|
| `GOOGLE_API_KEY` | **Yes** | — | Google Gemini API key used by the LLM & RAG embeddings. |
| `GEMINI_MODEL` | No | `gemini-3.8-flash` | Gemini model name (e.g. `gemini-3.8-flash`, `gemini-2.5-flash`). |
| `DJANGO_SECRET_KEY` | No | Auto-generated dev key | Django cryptography secret key. |
| `DJANGO_DEBUG` | No | `True` | Enables Django debug mode for local development. |
| `USE_POSTGRES` | No | `False` | When `True`, connects to Postgres; otherwise uses SQLite. |
| `POSTGRES_DB` | No | `tripi` | PostgreSQL database name. |
| `POSTGRES_USER` | No | `tripi` | PostgreSQL username. |
| `POSTGRES_PASSWORD` | No | `tripi_dev` | PostgreSQL user password. |
| `POSTGRES_HOST` | No | `localhost` | PostgreSQL host. |
| `USE_REDIS` | No | `False` | When `True`, connects to Redis; otherwise runs Celery in eager memory. |
| `REDIS_URL` | No | `redis://localhost:6379/0` | Redis broker and results connection string. |
| `SERPAPI_API_KEY` | No | — | Optional: unlocks real Google Flights search schedules & fares. |
| `AMADEUS_API_KEY` | No | — | Amadeus hotel search (test environment by default). |
| `AMADEUS_API_SECRET` | No | — | Optional: Amadeus API authentication secret. |
| `UNSPLASH_ACCESS_KEY`| No | — | Optional: fetches destination photo galleries from Unsplash. |
| `NEXT_PUBLIC_API_URL`| No | `http://localhost:8000` | Backend API base URL consumed by Next.js frontend. |

---

## 🧪 Testing & Quality Assurance

Run backend automated tests using pytest:

```bash
# Activate your virtual environment first
venv\Scripts\activate      # Windows
source venv/bin/activate   # macOS / Linux

# Run test suite
pytest

# Run Django unit tests directly
python backend/manage.py test backend/trips
```

---

## ❓ Troubleshooting & FAQ

<details>
<summary><b>1. "No module named django" or "No module named uvicorn"</b></summary>
Ensure your virtual environment is activated and dependencies are installed:
```bash
venv\Scripts\activate          # Windows
pip install -r requirements.txt
```
*Note: TriPi now uses Django (`python backend/manage.py runserver 8000`), so `uvicorn` is no longer used.*
</details>

<details>
<summary><b>2. "404 NOT_FOUND models/embedding-001" during RAG ingestion</b></summary>
The legacy Gemini embedding model `embedding-001` has been updated in `rag/store.py` to `models/gemini-embedding-001`. Run:
```bash
python -m rag.ingest
```
</details>

<details>
<summary><b>3. Do I need PostgreSQL or Redis to run the project locally?</b></summary>
**No.** TriPi includes automatic dev fallbacks. When `USE_POSTGRES` and `USE_REDIS` are not set to `true`, TriPi runs seamlessly with local **SQLite** and **in-memory Celery**, making local testing fast and zero-friction.
</details>

<details>
<summary><b>4. Port 8000 or Port 3000 is already in use</b></summary>
You can specify alternate ports:
```bash
# Backend on port 8001
python backend/manage.py runserver 8001

# Frontend on port 3001
cd frontend && npm run dev -- -p 3001
```
*(If you change the backend port, remember to set `NEXT_PUBLIC_API_URL=http://localhost:8001` in your frontend environment).*
</details>

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

<p align="center">
  Built with ❤️ by <a href="https://github.com/Shubhammm24">Shubham</a><br/>
  <sub>Powered by LangGraph · Google Gemini · Django REST Framework · Next.js</sub>
</p>


## Free Render demo

[Deploy the Blueprint](https://render.com/deploy?repo=https://github.com/Shubhammm24/TriPi)
from `master`. Review the preview before applying it. It should list only a
Free web service and Free Postgres database in Singapore. Use a workspace with
no payment method or with paid overages disabled. Check the workspace's
[free usage limits](https://render.com/docs/free) before deploying.

Enter `GOOGLE_API_KEY` directly in Render from a Gemini project with billing
disabled and free quota available. Never commit the key. If the default model
is unavailable, set `GEMINI_MODEL` to a supported free model for that project.
After startup, check `/health`, then use `/plan/` to generate a short trip.
The health check verifies the web process only. Automatic code deploys are off.

`Dockerfile.render` exports Next.js and serves the pages and API from Django
on one origin. Startup applies migrations. With `TRIPI_FREE_DEMO=true`, one
background thread processes queued PostgreSQL jobs in the web process. It
rechecks unfinished work on startup. Keep one Gunicorn worker. This demo
omits Redis, separate Celery workers, guide indexing and premium lookups.
Optional photo results need an Unsplash key. Use sample trip details.

The web service sleeps after 15 idle minutes. Free Postgres expires after
30 days. Export any itineraries you want to keep before then. For a sustained
deployment, use the separate services described below.

## Security setup (phase 1)

Phase 1 adds ownership checks, expiring guest credentials, shared admission
limits, password validation, and safe text escaping in maps/PDF exports.
The remaining deployment work from the audit is still required before launch.

### Apply and verify

```bash
pip install -r requirements-dev.txt
python backend/manage.py migrate
python -m pytest -p no:cacheprovider
cd frontend
npm run test:security
npm run build
```

Tests use an isolated in-memory database by default. Migration `0003` creates
admission-limit tables; apply it before serving requests with this version.

### Session access

New guest generate/chat responses include `guest_token`. Send it in
`X-Guest-Token` for task polling, refinement, and chat on that session. Tokens
expire after seven days and must not appear in URLs or logs. The frontend keeps
them in tab-scoped session storage, with an in-memory fallback. Existing guest
sessions without a credential are inaccessible through the API; start a new
session. There is intentionally no token recovery endpoint based on a UUID alone.
Authenticated sessions require the owning user's Bearer token or Django login;
a guest token cannot access an account-owned session. Session history remains
account-only. Unknown session IDs in chat return 404 instead of creating rows.

### Production settings

Set `DJANGO_ENV=production`, `DJANGO_DEBUG=False`, a randomly generated
`DJANGO_SECRET_KEY` of at least 50 characters, explicit `DJANGO_ALLOWED_HOSTS`,
and `USE_POSTGRES=true`. Startup rejects unsafe secrets, wildcard hosts, debug
mode in the production environment, and SQLite in production. Configure database
credentials separately. For a separate frontend origin, set
`DJANGO_CORS_ALLOWED_ORIGINS` to its HTTPS origin. Set
`DJANGO_CSRF_TRUSTED_ORIGINS` where cross-origin admin/session login is needed.
HTTPS redirects, secure session/CSRF cookies and HSTS are enabled with debug off.
Enable `DJANGO_TRUST_PROXY=true` only behind an ingress that strips incoming
forwarded-protocol headers and sets its own. Verify the final deployed configuration:

```bash
python backend/manage.py check --deploy --fail-level WARNING
```

### Usage limits

Defaults are 180 API requests/minute, 10 auth requests/minute, 30 AI request
attempts per 24-hour window, and two active AI jobs. AI quotas include extraction
on the standalone endpoint and invalid/rejected attempts; they are not a monetary spending cap. Limits apply
to both source IP and account, where authenticated, and are adjustable through the
variables in `.env.example`. Exceeding a limit returns 429 with `Retry-After`.
Counters are shared in the database and use PostgreSQL row locks in production.
Local SQLite development is not a concurrent production validation environment.

IP accounting uses `REMOTE_ADDR`, ignoring untrusted forwarded-IP headers.
Configure ingress client-IP handling and edge rate limits; otherwise users behind
one proxy/NAT share an IP allowance. Queued/running/retrying jobs keep their concurrency
slot until terminal status, including scheduled retries. Synchronous extraction
leases expire after ten minutes if the request process crashes. Phase 2 schedules stale-job recovery through Celery Beat. Expired quota rows and terminal
lease rows should be periodically pruned as part of operations setup.

Account password validation now uses Django's configured validators. Request
strings/lists are bounded, and trip duration is capped at 30 days.

## Durable execution (phase 2)

Apply migration `0004` before starting the updated API, workers, or scheduler.
Stop old workers first; they do not implement execution claims. Existing saved
trips/messages are retained. Legacy queued jobs without persisted prompts cannot
be reconstructed after a lost broker message and eventually fail safely.

Conversation context now comes from PostgreSQL in production (SQLite locally):
saved preferences, the latest itinerary up to 40,000 characters, and the latest
12 committed messages up to 4,000 characters each. There is no process-local
LangGraph checkpoint. This preserves conversation across workers and restarts,
but does not resume halfway through a tool call; failed attempts restart the run.

Tasks move through `queued -> running -> completed`, or `running -> retrying ->
running -> failed/completed`. Legacy `pending` records remain readable. A maximum
of two execution attempts is enforced in the database. Empty model output fails
instead of producing a fake successful itinerary. Error responses omit provider
exception details. Chat persists messages only; generate/refine creates a new
itinerary version. Refinement asks the model for the complete updated plan.

PostgreSQL session row locks serialize task claims and result commits. Every
execution has an expiring claim token: an expired/recovered worker cannot overwrite
newer results. Messages, itinerary version, task result and session state commit
in one transaction, with unique task/result constraints. Duplicate delivery of
one task UUID cannot commit twice. Submitting a new HTTP request still creates a
new task; this is job-delivery idempotency, not HTTP request deduplication.

Celery Beat runs recovery every 60 seconds. It republishes queued requests whose
initial broker delivery failed, recovers expired 180-second execution claims,
and fails requests waiting longer than 15 minutes. Keep exactly one Beat
scheduler running. Docker Compose now includes `celery-beat` and persistent Redis
AOF storage. For non-Docker background execution, enable `USE_REDIS=true` and run:

```bash
# From backend/, in separate processes with the same environment:
celery -A tripi_project worker -l info --concurrency=2
celery -A tripi_project beat -l info
```

Production startup now requires Redis-backed execution. Local eager mode retries
inline without Beat; queued-job recovery after a local process crash still needs
a scheduler. A broker outage returns 202 with a durable queued task, rather than
reporting failure and inviting duplicate submissions. Frontend polling treats
queued/retrying as active; refresh recovery and longer polling UX remain phase 4.

Task metrics store attempt count, execution duration, and provider-reported token
usage for the successful attempt. Missing/failed provider usage is unknown, not
zero. External model/tool calls may repeat after a crash; exactly-once provider
billing is not guaranteed. Durations exclude time spent waiting in the queue.

The task regression suite mocks providers and delivery. PostgreSQL lock tests
are opt-in and use a dedicated `test_tripi_jobs` database (the role needs CREATEDB):

```powershell
$env:TRIPI_TEST_POSTGRES = "1"
# Set POSTGRES_HOST, POSTGRES_PORT, POSTGRES_USER, POSTGRES_PASSWORD for a test server.
python -m pytest backend/trips/test_tasks.py -p no:cacheprovider
```

These integration tests are skipped by the default SQLite suite. Actual worker
crash/restart, broker outage and PostgreSQL concurrency validation in staging are
still required before public deployment.

## Travel data and estimates (phase 3)

Apply the new migrations with `python backend/manage.py migrate` before restarting
the API and worker. Existing budget strings are retained. During refinement,
legacy budgets are parsed when possible. Unrecognized amounts leave the written
plan available with an explicit map/budget error.

- Use YYYY-MM-DD dates, starting today or later. The end date is checkout.
  Same-day trips count as one day. The server derives duration, rejects conflicting
  lengths and accepts at most 30 days.
- Send a positive decimal `budget` and `budget_currency` (USD, INR, EUR, GBP,
  JPY, CAD, AUD, SGD, AED, CHF, THB or NZD). Use at most two decimal places,
  or whole yen. Legacy currency prefixes and grouped amounts are supported.
  Unqualified amounts default to USD.
- Generation and refinement now run one additional extraction call in the worker.
  Each saved version includes validated places and a budget breakdown. Polling
  returns these in `result.structured_data`. The original budget comes from the
  request and estimated totals are computed from the five categories. Coordinates
  are range-checked, not independently geocoded. Confirm locations and prices.
- Extraction failures return a completed written plan with null structured data
  and `result.extraction_error`. The standalone extraction endpoint requires
  itinerary, destination and budget, accepts optional duration and currency,
  and returns 502 for invalid or unavailable provider output. Text longer than
  40,000 characters is rejected for extraction instead of silently truncated.
- `result.sources` distinguishes live lookups, saved guides, test data and
  unavailable tools. A successful lookup does not verify every generated detail.
  Set `AMADEUS_ENV=production` only with production Amadeus credentials.
  Flight search uses `SERPAPI_API_KEY`. Hotel totals cover the stay.
- Run `docker compose exec celery-worker python -m rag.ingest` to index the guides.
  The Compose worker uses a persistent volume. On Render, mount a persistent
  disk on the worker and set `TRIPI_RAG_DIR` to that mount. Run ingestion on
  that worker. The dedicated collection is synchronized by relative file path
  and chunk position. Re-ingesting replaces changed chunks and removes stale
  entries after successful writes. Empty source directories leave the index intact.
