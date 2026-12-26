"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { pageLabel, send, useAction, useGet, type ChatMessage, type Course } from "../api";
import { TrashIcon } from "../icons";
import { Empty, ErrorNote, Loading, ModelNotice, RichText } from "../ui";

const REASONS = ["答案不对", "引用对不上", "没答到点上", "看不懂"];
const NOTICES: Record<string, string> = {
  unverified: "这段回答的引文没有在原文里核对上，请打开来源自己确认后再用。",
  insufficient: "资料里没有足够的依据，所以没有给出完整答案。",
  retrieval_only: "当前只能查找原文，还不能生成回答。",
};

function Answer({ message, busy, onAsk }: { message: ChatMessage; busy: boolean; onAsk: (question: string) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [feedback, setFeedback] = useState(message.feedback);
  const [choosing, setChoosing] = useState(false);
  const action = useAction();

  function rate(value: 1 | -1, reason?: string) {
    void action.run("rate", async () => {
      await send("POST", `/messages/${message.id}/feedback`, { value, reason });
      setFeedback(value);
      setChoosing(false);
    });
  }

  const verified = message.citations.filter((item) => item.verified).length;
  return (
    <article className="bubble answer">
      {message.status && NOTICES[message.status] && <p className="notice">{NOTICES[message.status]}</p>}
      <RichText text={message.content} onCite={setOpen} />
      {message.citations.length > 0 && (
        <div className="citations">
          <h4>来源{message.status === "answered" && `（${verified} / ${message.citations.length} 条引文与原文一致）`}</h4>
          {message.citations.map((item) => (
            <div className="citation" key={item.id}>
              <button type="button" aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>
                <span className="cite">{item.id}</span> {item.document_name} · {pageLabel(item.document_name, item.page)}
                {message.status !== "retrieval_only" && <span className={`tag ${item.verified ? "tag-good" : "tag-warn"}`}>{item.verified ? "引文已核对" : "引文未核实"}</span>}
              </button>
              {open === item.id && <div className="citation-body">{item.quote && <blockquote>{item.quote}</blockquote>}<pre>{item.text}</pre></div>}
            </div>
          ))}
        </div>
      )}
      {(message.details.follow_ups?.length ?? 0) > 0 && (
        <div className="row">{message.details.follow_ups?.map((text) => <button className="chip" type="button" key={text} disabled={busy} onClick={() => onAsk(text)}>{text}</button>)}</div>
      )}
      <footer className="answer-foot">
        <span>{message.latency_ms !== null && `用时 ${(message.latency_ms / 1000).toFixed(1)} 秒`}</span>
        <button className="text-button" type="button" aria-pressed={feedback === 1} disabled={Boolean(action.busy)} onClick={() => rate(1)}>{feedback === 1 ? "已标记有用" : "有用"}</button>
        <button className="text-button" type="button" aria-pressed={feedback === -1} disabled={Boolean(action.busy)} onClick={() => setChoosing(!choosing)}>{feedback === -1 ? "已反馈问题" : "有问题"}</button>
      </footer>
      {choosing && <div className="row" role="group" aria-label="问题类型">{REASONS.map((reason) => <button className="chip" type="button" key={reason} onClick={() => rate(-1, reason)}>{reason}</button>)}</div>}
      <ErrorNote>{action.error}</ErrorNote>
    </article>
  );
}

type Saved = { id: number; messages: ChatMessage[] };

export default function Ask({ course, initial }: { course: Course; initial: number | null }) {
  const history = useGet<{ id: number; title: string }[]>(`/courses/${course.id}/conversations`);
  const [active, setActive] = useState<number | null>(initial);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(initial !== null);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState("");
  const [language, setLanguage] = useState("zh");
  const [detail, setDetail] = useState("standard");
  const action = useAction();
  const end = useRef<HTMLDivElement>(null);
  const ready = course.documents.some((item) => item.status === "ready");

  useEffect(() => {
    if (initial === null) return;
    let current = true;
    send<Saved>("GET", `/conversations/${initial}`)
      .then((data) => { if (current) setMessages(data.messages); })
      .catch(() => { if (current) setActive(null); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [initial]);

  useEffect(() => { end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [messages, pending]);

  function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || action.busy) return;
    setPending(trimmed);
    setQuestion("");
    void action.run("ask", async () => {
      try {
        const data = await send<{ conversation_id: number; message: ChatMessage }>("POST", `/courses/${course.id}/ask`,
          { question: trimmed, conversation_id: active, language, detail });
        const asked: ChatMessage = { id: -data.message.id, role: "user", content: trimmed, status: null, citations: [], latency_ms: null, feedback: null, details: {} };
        setMessages((current) => [...current, asked, data.message]);
        if (active === null) history.reload();
        setActive(data.conversation_id);
      } catch (reason) {
        setQuestion(trimmed); // Keep the student's words after a failure.
        throw reason;
      } finally {
        setPending("");
      }
    });
  }

  function open(id: number | null) {
    if (action.busy) return;
    setActive(id);
    setMessages([]);
    if (id !== null) void action.run("open", async () => setMessages((await send<Saved>("GET", `/conversations/${id}`)).messages));
  }

  return (
    <div className="ask-layout">
      <aside className="panel history" aria-label="历史对话">
        <button className="button secondary" type="button" onClick={() => open(null)}>新对话</button>
        {history.data?.map((item) => (
          <div className={`history-item ${item.id === active ? "active" : ""}`} key={item.id}>
            <button type="button" onClick={() => open(item.id)}>{item.title}</button>
            <button className="icon-button" type="button" aria-label={`删除对话 ${item.title}`} onClick={() => void action.run("delete", async () => {
              await send("DELETE", `/conversations/${item.id}`);
              if (item.id === active) { setActive(null); setMessages([]); }
              history.reload();
            })}><TrashIcon width={14} height={14} /></button>
          </div>
        ))}
      </aside>
      <section className="panel chat">
        <ModelNotice>还没有连接大模型。现在可以免费查找原文，要生成回答需要连接你自己的大模型。</ModelNotice>
        <div className="messages" aria-live="polite">
          {(loading || action.busy === "open") && <Loading />}
          {!loading && messages.length === 0 && !pending && action.busy !== "open" && (
            <Empty title="问一个和这门课有关的问题">可以用中文问英文资料。回答只依据你上传的内容，每个来源都能点开核对。</Empty>
          )}
          {messages.map((message) => message.role === "user"
            ? <p className="bubble question" key={message.id}>{message.content}</p>
            : <Answer key={message.id} message={message} busy={Boolean(action.busy)} onAsk={ask} />)}
          {pending && <><p className="bubble question">{pending}</p><Loading label="正在查找资料并核对引文…" /></>}
          <div ref={end} />
        </div>
        <ErrorNote>{action.error}</ErrorNote>
        <form className="ask-form" onSubmit={(event: FormEvent) => { event.preventDefault(); ask(question); }}>
          <textarea aria-label="你的问题" rows={2} maxLength={2000} value={question} disabled={!ready} onChange={(event) => setQuestion(event.target.value)}
            placeholder={ready ? "例如：星型模型和雪花模型该怎么选？" : "先在“资料”里上传并处理完一份文件"}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); ask(question); } }} />
          <div className="row">
            <label className="inline-field">语言 <select value={language} onChange={(event) => setLanguage(event.target.value)}><option value="zh">中文</option><option value="en">英文</option><option value="bilingual">中英对照</option></select></label>
            <label className="inline-field">详细程度 <select value={detail} onChange={(event) => setDetail(event.target.value)}><option value="brief">简短</option><option value="standard">标准</option><option value="deep">详细</option></select></label>
            <button className="button primary push" type="submit" disabled={!ready || !question.trim() || Boolean(action.busy)}>提问</button>
          </div>
        </form>
      </section>
    </div>
  );
}
