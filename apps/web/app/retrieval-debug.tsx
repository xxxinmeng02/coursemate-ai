"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, searchCourse, type SearchResult } from "./course-api";
import { useT } from "./i18n";

export default function RetrievalDebug({ courseId }: { courseId: number }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [topK, setTopK] = useState(5);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = query.trim();
    if (!normalized) {
      setError(t("请先输入问题。"));
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setSearching(true);
    setResults(null);
    setError("");
    setSubmittedQuery(normalized);
    try {
      const data = await searchCourse(courseId, normalized, topK, controller.signal);
      if (!controller.signal.aborted) setResults(data.results);
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(reason instanceof ApiError
        ? t("错误 {status}：{message}", { status: reason.status, message: reason.message })
        : t("连不上检索服务，请确认后端已启动后重试。"));
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  }

  return (
    <details className="retrieval-debug">
      <summary>{t("检索调试")} <span>{t("内部测试用")}</span></summary>
      <div className="retrieval-debug-body">
        <p>{t("查看语义检索返回的原文段落，不生成回答。")}</p>
        <form onSubmit={handleSearch}>
          <label htmlFor="retrieval-query">{t("检索问题")}</label>
          <textarea
            id="retrieval-query"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("例如：Why declare the grain first?")}
            maxLength={2000}
            rows={3}
            disabled={searching}
            aria-describedby="retrieval-query-help"
          />
          <small id="retrieval-query-help">{t("最多 2000 字。")}</small>
          <div className="retrieval-controls">
            <label htmlFor="retrieval-top-k">{t("返回段数")}
              <select id="retrieval-top-k" value={topK} disabled={searching}
                onChange={(event) => setTopK(Number(event.target.value))}>
                {[3, 5, 10, 20, 50].map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <button className="button primary" type="submit" disabled={searching}>
              {searching ? t("正在检索…") : t("检索原文")}
            </button>
          </div>
        </form>
        <div aria-live="polite" aria-busy={searching}>
          {error && <p className="upload-message upload-error" role="alert">{error}</p>}
          {results && (
            <>
              <p className="retrieval-query">{t("检索词：")}<strong>{submittedQuery}</strong></p>
              {results.length === 0 ? (
                <p className="retrieval-empty" role="status">
                  {t("没有可检索的段落。请确认资料已处理完成，并用当前的向量模型建立了索引。")}
                </p>
              ) : (
                <>
                  <p className="retrieval-score-note">{t("分数是语义相似度，越高越接近，不代表答案的可信度。")}</p>
                  <ol className="retrieval-results">
                    {results.map((result, index) => (
                      <li key={result.chunk_id}>
                        <div className="retrieval-result-heading">
                          <strong>#{index + 1} · {result.document_name}</strong>
                          <span>{t("页码 {page} · 分数 {score}", { page: result.page_number ?? t("未知"), score: result.score.toFixed(4) })}</span>
                        </div>
                        <small>{t("段落 #{chunk_id} · 资料 #{document_id}", { chunk_id: result.chunk_id, document_id: result.document_id })}</small>
                        <pre>{result.text}</pre>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </details>
  );
}
