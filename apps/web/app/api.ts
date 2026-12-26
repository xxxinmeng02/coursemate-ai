"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ApiError, onConnectionChange, parseConnection, request, savedConnection } from "./course-api";
import { translate, useT } from "./i18n";
import type { Translate } from "./translate";

export type DocumentKind = "lecture" | "assignment" | "exam" | "notes";
export type ProcessingState = "processing" | "indexed" | "not_indexed" | "failed";
export type CourseDocument = {
  id: number; name: string; created_at: string; status: string;
  kind: DocumentKind; processing_state: ProcessingState;
};
export type Course = {
  id: number; name: string; created_at: string; exam_date: string | null;
  daily_minutes: number; documents: CourseDocument[];
};
export type Citation = {
  id: number; document_id: number; document_name: string; page: number | null;
  text: string; quote: string | null; verified: boolean;
};
export type ChatMessage = {
  id: number; role: "user" | "assistant"; content: string;
  status: "answered" | "unverified" | "insufficient" | "retrieval_only" | null;
  citations: Citation[]; latency_ms: number | null; feedback: 1 | -1 | null;
  details: { query?: string; follow_ups?: string[] };
};
export type Task = {
  id: number; course_id: number; title: string; kind: "assignment" | "review" | "practice" | "custom";
  minutes: number; due_date: string | null; scheduled_date: string | null; reason: string | null; done: boolean;
};
export type Mastery = { topic: string; attempts: number; accuracy: number; level: "unknown" | "weak" | "fair" | "strong" };
export type Status = { llm: string | null; embeddings: boolean };

export function send<T>(method: string, path: string, body?: unknown) {
  return request<T>(path, {
    method,
    ...(body === undefined ? {} : {
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
  });
}

export function errorText(reason: unknown) {
  if (reason instanceof ApiError) return reason.message;
  return translate("连不上后端服务，请确认它已经启动，然后重试。");
}

/** Load a GET endpoint, again when the language changes. Results for an earlier path are never shown. */
export function useGet<T>(path: string) {
  const { language } = useT();
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{ path: string; data?: T; error?: string; status?: number }>({ path });

  useEffect(() => {
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal })
      .then((data) => setState({ path, data }))
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setState((current) => ({
          path, data: current.path === path ? current.data : undefined,
          error: errorText(reason), status: reason instanceof ApiError ? reason.status : undefined,
        }));
      });
    return () => controller.abort();
  }, [path, version, language]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const current = state.path === path ? state : { path };
  return { data: current.data, error: current.error, status: current.status, reload };
}

/** The user's own model, or null. Also null while rendering on the server. */
export function useConnection() {
  const raw = useSyncExternalStore(onConnectionChange, savedConnection, () => null);
  return useMemo(() => parseConnection(raw), [raw]);
}

/** The model that will answer: the user's own first, then one set up on the server. */
export function useModel() {
  const connection = useConnection();
  const { data } = useGet<Status>("/status");
  return { model: connection?.model ?? data?.llm ?? null, loading: !connection && !data };
}

/** Run one user action at a time and keep its error next to the control. */
export function useAction() {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function run(name: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(name);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy("");
    }
  }
  return { busy, error, setError, run };
}

/** The student's own calendar date, not UTC. */
export function localToday() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
}

export function formatDay(value: string, t: Translate) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat(t.language === "zh" ? "zh-CN" : "en-GB", { month: "long", day: "numeric", weekday: "short" })
    .format(new Date(year, month - 1, day));
}

export function daysUntil(value: string, today = localToday()) {
  return Math.round((Date.parse(value) - Date.parse(today)) / 86_400_000);
}

export function percent(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : `${Math.round(value * 100)}%`;
}

export function pageLabel(name: string, page: number | null, t: Translate) {
  if (page === null) return t("页码未知");
  if (/\.pdf$/i.test(name)) return t("第 {page} 页", { page });
  return /\.pptx$/i.test(name) ? t("第 {page} 张幻灯片", { page }) : t("第 {page} 节", { page });
}
