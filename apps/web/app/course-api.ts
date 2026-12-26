export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/** A chat model the user pays for. It lives in this browser and is never saved on the server. */
export type LlmConnection = { provider: string; model: string; key: string };

const CONNECTION = "coursemate.llm";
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
  for (const store of stores()) {
    const value = store.getItem(CONNECTION);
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
  local?.removeItem(CONNECTION);
  session?.removeItem(CONNECTION);
  if (connection) (remember ? local : session)?.setItem(CONNECTION, JSON.stringify(connection));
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
    headers: {
      Accept: "application/json",
      ...(typeof document === "undefined" ? {} : { "Accept-Language": document.documentElement.lang }),
      ...(usesModel ? connectionHeaders(parseConnection(savedConnection())) : {}),
      ...options.headers,
    },
  });

  if (!response.ok) {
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
