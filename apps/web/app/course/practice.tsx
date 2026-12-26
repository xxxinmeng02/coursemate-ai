"use client";

import { useState } from "react";
import { percent, send, useAction, useGet, type Citation, type Course, type Mastery } from "../api";
import { DocumentSelect, Empty, ErrorNote, Loading, ModelNotice, readyDocuments, Source } from "../ui";

type Question = {
  id: number; type: "single" | "boolean" | "short"; topic: string; difficulty: string; question: string;
  options: string[]; attempts: number; last_attempt: { answer: string; score: number; feedback: string | null } | null;
  answer?: string; explanation?: string; citation?: Citation;
};
const LEVELS = { unknown: "再答一题才能判断", weak: "薄弱", fair: "基本掌握", strong: "掌握" };
const TYPES = { single: "选择题", boolean: "判断题", short: "简答题" };

function choices(question: Question): [string, string][] {
  return question.type === "boolean" ? [["true", "正确"], ["false", "错误"]]
    : question.options.map((text, index) => ["ABCD"[index], text]);
}

function QuestionCard({ question, onChange }: { question: Question; onChange: () => void }) {
  const [answer, setAnswer] = useState("");
  const [retrying, setRetrying] = useState(false);
  const action = useAction();
  const last = retrying ? null : question.last_attempt;
  const right = question.type === "boolean" ? (question.answer === "true" ? "正确" : "错误") : question.answer;
  return (
    <article className="quiz-card">
      <p className="muted">{TYPES[question.type]} · {question.topic}</p>
      <p className="quiz-question">{question.question}</p>
      {question.type === "short"
        ? <textarea aria-label="你的答案" rows={3} maxLength={4000} value={last ? last.answer : answer} disabled={Boolean(last)} onChange={(event) => setAnswer(event.target.value)} />
        : <fieldset disabled={Boolean(last)}><legend className="sr-only">选项</legend>{choices(question).map(([value, text]) => (
          <label className="option" key={value}><input type="radio" name={`question-${question.id}`} value={value} checked={(last ? last.answer : answer) === value} onChange={() => setAnswer(value)} />{question.type === "single" && `${value}. `}{text}</label>))}</fieldset>}
      <ErrorNote>{action.error}</ErrorNote>
      {last ? (
        <div className={last.score === 1 ? "result good" : "result bad"}>
          <strong>{last.score === 1 ? "答对了" : last.score > 0 ? "部分正确" : "答错了"}</strong>
          {last.feedback && <p>{last.feedback}</p>}
          <p>参考答案：{right}</p><p>{question.explanation}</p>
          <Source citation={question.citation ?? null} />
          <button className="text-button" type="button" onClick={() => { setRetrying(true); setAnswer(""); }}>再做一次</button>
        </div>
      ) : (
        <div className="row">
          <button className="button secondary" type="button" disabled={!answer.trim() || Boolean(action.busy)} onClick={() => void action.run("answer", async () => { await send("POST", `/quiz/${question.id}/attempts`, { answer }); setRetrying(false); onChange(); })}>{action.busy === "answer" ? "正在批改…" : "提交"}</button>
          <button className="text-button danger-text" type="button" onClick={() => void action.run("delete", async () => { await send("DELETE", `/quiz/${question.id}`); onChange(); })}>删除这题</button>
        </div>
      )}
    </article>
  );
}

export default function Practice({ course }: { course: Course }) {
  const { data, error, reload } = useGet<{ questions: Question[]; mastery: Mastery[] }>(`/courses/${course.id}/quiz`);
  const documents = readyDocuments(course.documents, ["lecture", "notes"]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [count, setCount] = useState(5);
  const [difficulty, setDifficulty] = useState("medium");
  const [topic, setTopic] = useState("");
  const [note, setNote] = useState("");
  const [filter, setFilter] = useState<"todo" | "wrong" | "all">("todo");
  const action = useAction();
  const documentId = chosen ?? documents[0]?.id ?? null;
  const all = data?.questions ?? [];
  const wrong = all.filter((item) => item.last_attempt && item.last_attempt.score < 1);
  const lists = { todo: all.filter((item) => !item.last_attempt), wrong, all };
  // A just-answered question stays visible so the student can read the explanation.
  const [kept, setKept] = useState<number[]>([]);
  const shown = filter === "todo" ? all.filter((item) => !item.last_attempt || kept.includes(item.id)) : lists[filter];

  function generate() {
    void action.run("build", async () => {
      setNote("");
      const made = await send<{ questions: Question[]; dropped: number }>("POST", `/courses/${course.id}/quiz`,
        { document_id: documentId, count, difficulty, topic: topic || null });
      setNote(`新增 ${made.questions.length} 道题${made.dropped ? `，另有 ${made.dropped} 道因为答案在原文里找不到依据，没有收录` : ""}。`);
      setFilter("todo");
      setKept([]);
      reload();
    });
  }

  return (
    <>
      <section className="panel">
        <h2>出一组练习</h2>
        <p className="muted">题目只出自你的资料。答案在原文里找不到依据的题会自动去掉。</p>
        <ModelNotice>出题和批改简答题需要先连接你自己的大模型。</ModelNotice>
        {documents.length === 0 ? <Empty title="还没有可用的资料">先在“资料”里上传课件。</Empty> : (
          <div className="form-row">
            <DocumentSelect id="quiz-document" label="选择资料" documents={course.documents} prefer={["lecture", "notes"]} value={documentId} onChange={setChosen} />
            <label className="field narrow" htmlFor="quiz-count">题数<select id="quiz-count" value={count} onChange={(event) => setCount(Number(event.target.value))}>{[3, 5, 8, 10].map((value) => <option key={value}>{value}</option>)}</select></label>
            <label className="field narrow" htmlFor="quiz-level">难度<select id="quiz-level" value={difficulty} onChange={(event) => setDifficulty(event.target.value)}><option value="easy">基础</option><option value="medium">中等</option><option value="hard">较难</option></select></label>
            <label className="field narrow" htmlFor="quiz-topic">知识点<select id="quiz-topic" value={topic} onChange={(event) => setTopic(event.target.value)}><option value="">不限</option>{data?.mastery.map((item) => <option key={item.topic}>{item.topic}</option>)}</select></label>
            <button className="button primary" type="button" disabled={Boolean(action.busy)} onClick={generate}>{action.busy === "build" ? "正在出题…" : "出题"}</button>
          </div>
        )}
        <ErrorNote>{action.error || error}</ErrorNote>
        {note && <p className="good-note" role="status">{note}</p>}
      </section>
      {!data && !error && <Loading />}
      {data && data.mastery.length > 0 && (
        <section className="panel">
          <h2>知识点掌握情况</h2>
          <ul className="mastery">{data.mastery.map((item) => (
            <li key={item.topic}><span>{item.topic}</span><progress value={item.accuracy} max={1} aria-label={`${item.topic} 正确率`} /><span>{percent(item.accuracy)}（{item.attempts} 次）</span><span className={`tag ${item.level === "weak" ? "tag-warn" : item.level === "unknown" ? "" : "tag-good"}`}>{LEVELS[item.level]}</span></li>
          ))}</ul>
        </section>
      )}
      {all.length > 0 && (
        <section className="panel">
          <div className="row segmented" role="group" aria-label="筛选题目">
            {([["todo", "待做"], ["wrong", "错题"], ["all", "全部"]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setKept([]); }}>{label} {lists[key].length}</button>)}
          </div>
          {shown.length === 0 ? <Empty title={filter === "wrong" ? "没有错题" : "这组题都做完了"} /> : shown.map((item) => <QuestionCard key={item.id} question={item} onChange={() => { setKept((ids) => [...ids, item.id]); reload(); }} />)}
        </section>
      )}
    </>
  );
}
