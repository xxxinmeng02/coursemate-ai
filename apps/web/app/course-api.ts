export const API_URL = onPageHost(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000");

/** localhost and 127.0.0.1 are one computer but two sites, and the sign-in cookie only works within one. */
function onPageHost(url: string) {
  const host = typeof window === "undefined" ? "" : window.location.hostname;
  return ["localhost", "127.0.0.1"].includes(host) ? url.replace(/^(http:\/\/)(localhost|127\.0\.0\.1)(?=[:/]|$)/, `$1${host}`) : url;
}

export type Account = { id: number; email: string; is_admin: boolean };

let account: Account | null = null;
const accountListeners = new Set<() => void>();
const LAST_ACCOUNT = "coursemate.account";

/** Must run before a page reads or saves anything that belongs to one person. */
export function setAccount(next: Account | null) {
  account = next;
  if (!next?.is_admin) return;
  // The key saved before accounts existed belongs to the person who ran the site.
  for (const store of stores()) {
    const old = store.getItem(CONNECTION);
    if (!old) continue;
    if (!savedConnection()) store.setItem(connectionName(), old);
    store.removeItem(CONNECTION);
  }
}

/** Tell the other tabs that someone else is using this browser now. */
export function announceAccount(next: Account | null) {
  stores()[0]?.setItem(LAST_ACCOUNT, String(next?.id ?? ""));
}

/** Runs when another tab signs in or out, or when the API no longer accepts the session. */
export function onAccountChange(listener: () => void) {
  const fromTab = (event: StorageEvent) => {
    if (event.key === LAST_ACCOUNT && event.newValue !== String(account?.id ?? "")) listener();
  };
  accountListeners.add(listener);
  window.addEventListener("storage", fromTab);
  return () => { accountListeners.delete(listener); window.removeEventListener("storage", fromTab); };
}

/** A chat model the user pays for. It lives in this browser and is never saved on the server. */
export type LlmConnection = { provider: string; model: string; key: string };

const CONNECTION = "coursemate.llm";
/** Each account has its own key, so people sharing a browser do not spend each other's money. */
const connectionName = () => `${CONNECTION}.${account?.id}`;
const listeners = new Set<() => void>();

function stores(): Storage[] {
  try {
    return [window.localStorage, window.sessionStorage];
  } catch {
    return []; // No browser storage: server rendering, or blocked by the user.
  }
}

/** The raw saved text, so React can compare snapshots cheaply. */
export function savedConnection(): string | null {
  if (!account) return null;
  for (const store of stores()) {
    const value = store.getItem(connectionName());
    if (value) return value;
  }
  return null;
}

export function parseConnection(raw: string | null): LlmConnection | null {
  try {
    const value = JSON.parse(raw ?? "null");
    return value?.provider && value.model && value.key ? value : null;
  } catch {
    return null;
  }
}

export function saveConnection(connection: LlmConnection | null, remember = true) {
  const [local, session] = stores();
  local?.removeItem(connectionName());
  session?.removeItem(connectionName());
  if (connection) (remember ? local : session)?.setItem(connectionName(), JSON.stringify(connection));
  listeners.forEach((listener) => listener());
}

export function onConnectionChange(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
}

export function connectionHeaders(connection: LlmConnection | null): Record<string, string> {
  return connection
    ? { "X-LLM-Provider": connection.provider, "X-LLM-Model": connection.model, "X-LLM-Key": connection.key }
    : {};
}

export type CourseSummary = {
  id: number;
  name: string;
  created_at: string;
};

export type ProcessingState = "processing" | "indexed" | "not_indexed" | "failed";

export type DocumentSummary = {
  id: number;
  name: string;
  created_at: string;
  status: string;
  processing_state: ProcessingState;
};

export type CourseDetail = CourseSummary & {
  documents: DocumentSummary[];
};

export type SearchResult = {
  chunk_id: number;
  text: string;
  page_number: number | null;
  document_id: number;
  document_name: string;
  score: number;
};

export function searchCourse(courseId: number, query: string, topK = 5, signal?: AbortSignal) {
  return request<{ results: SearchResult[] }>(`/courses/${courseId}/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, top_k: topK }),
    signal,
  });
}

type FastApiError = {
  detail?: string | Array<{ msg?: string }>;
};

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function errorMessage(payload: FastApiError | null, fallback: string) {
  if (typeof payload?.detail === "string") return payload.detail;

  if (Array.isArray(payload?.detail)) {
    const message = payload.detail.find((item) => item.msg)?.msg;
    if (message) return message;
  }

  return fallback;
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  // Reading data never calls a model, so the key only travels with actions.
  const usesModel = options.method === "POST";
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    cache: "no-store",
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(typeof document === "undefined" ? {} : { "Accept-Language": document.documentElement.lang }),
      ...(usesModel ? connectionHeaders(parseConnection(savedConnection())) : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
    if (response.status === 401 && account && !path.startsWith("/auth/")) accountListeners.forEach((listener) => listener());
    let payload: FastApiError | null = null;
    try {
      payload = (await response.json()) as FastApiError;
    } catch {
      // The API may be unavailable or return a non-JSON proxy response.
    }

    throw new ApiError(
      errorMessage(payload, `Request failed with status ${response.status}`),
      response.status,
    );
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function listCourses(signal?: AbortSignal) {
  return request<CourseSummary[]>("/courses", { signal });
}

export function createCourse(name: string) {
  return request<CourseSummary>("/courses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export function getCourse(courseId: number, signal?: AbortSignal) {
  return request<CourseDetail>(`/courses/${courseId}`, { signal });
}

export function deleteCourse(courseId: number) {
  return request<void>(`/courses/${courseId}`, { method: "DELETE" });
}

export function uploadDocument(courseId: number, file: File) {
  const formData = new FormData();
  formData.append("file", file);

  return request<DocumentSummary>(`/courses/${courseId}/documents`, {
    method: "POST",
    body: formData,
  });
}

export function processDocument(courseId: number, documentId: number) {
  return request<DocumentSummary>(`/courses/${courseId}/documents/${documentId}/process`, {
    method: "POST",
  });
}
