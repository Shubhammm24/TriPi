import { guestHeaders, rememberGuest } from "./sessionAccess";
import type { PlanResult } from "@/types/itinerary";

const base = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
export type Action = "generate" | "refine" | "chat";
export interface Job {
  action: Action;
  taskId: string;
  sessionId: string;
}

export class PlannerError extends Error {
  constructor(message: string, readonly transient = false, readonly retryAfter = 0) {
    super(message);
  }
}

interface Options {
  signal: AbortSignal;
  sessionId?: string;
  accessToken?: string;
  body?: object;
  timeout?: number;
}

export async function request<T>(path: string, options: Options): Promise<T> {
  const { signal, sessionId, accessToken, body, timeout = 20000 } = options;
  const headers: Record<string, string> = accessToken
    ? { Authorization: "Bearer " + accessToken } : guestHeaders(sessionId);
  if (body) headers["Content-Type"] = "application/json";
  try {
    const res = await fetch(base + "/api/" + path, {
      method: body ? "POST" : "GET", headers, body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]), cache: "no-store",
    });
    const data = await res.json().catch(error => {
      if (res.ok && !(error instanceof SyntaxError)) throw error;
      return null;
    });
    if (!res.ok) {
      if ([401, 403, 404].includes(res.status)) {
        throw new PlannerError("This trip is unavailable or access expired. Start a new trip.");
      }
      const retry = res.headers.get("Retry-After");
      const delay = Number(retry) * 1000 || (retry && Date.parse(retry) - Date.now()) || 0;
      if (res.status === 429 || res.status >= 500 || res.status === 408) {
        throw new PlannerError("The planner is busy. Try again later.", true, delay);
      }
      const details = data && Object.values(data).flat().filter(v => typeof v === "string").join(" ");
      throw new PlannerError(details || "Check your trip details and try again.");
    }
    if (!data) throw new PlannerError("Invalid planner response. Please try again.");
    return data;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof PlannerError) throw error;
    throw new PlannerError("Connection interrupted. Check your network and try again.", true);
  }
}

export async function submit(action: Action, body: object, options: Options): Promise<Job> {
  const data = await request<{task_id: string; session_id: string; guest_token?: string}>(
    action, { ...options, body }
  );
  if (!data.task_id || !data.session_id) throw new PlannerError("Missing trip reference. Try again.");
  rememberGuest(data.session_id, data.guest_token);
  return { action, taskId: data.task_id, sessionId: data.session_id };
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

interface Task {
  status: string;
  result?: PlanResult;
  error?: string;
}

// A watch can be resumed without submitting a second paid request.
export async function watch(job: Job, signal: AbortSignal, progress: (text: string) => void,
  accessToken?: string, deadline = Date.now() + 22 * 60000): Promise<PlanResult> {
  let interval = 1500;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    let delay = interval;
    try {
      const task = await request<Task>("tasks/" + encodeURIComponent(job.taskId) + "/", {
        sessionId: job.sessionId, signal, accessToken,
        timeout: Math.max(1, Math.min(15000, deadline - Date.now())),
      });
      signal.throwIfAborted();
      if (task.status === "completed" && task.result?.itinerary) return task.result;
      if (task.status === "failed") throw new PlannerError(task.error || "Planning failed. Try again.");
      if (!["queued", "pending", "running", "retrying"].includes(task.status)) {
        throw new PlannerError("Unexpected planner response. Please try again.");
      }
      progress(task.status === "retrying" ? "Retrying your request..." :
        task.status === "running" ? "Preparing your response..." : "Waiting for a planner...");
      interval = Math.min(6000, interval * 1.4);
    } catch (error) {
      if (!(error instanceof PlannerError && error.transient)) throw error;
      progress("Connection interrupted. Reconnecting...");
      interval = Math.min(30000, interval * 2);
      delay = Math.max(error.retryAfter, interval);
    }
    await wait(Math.min(delay, Math.max(0, deadline - Date.now())), signal);
  }
  throw new PlannerError("Still waiting for a response. Resume to check again.", true);
}
