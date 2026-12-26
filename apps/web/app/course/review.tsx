"use client";

import { useState } from "react";
import { send, useAction, useGet, type Citation, type Course } from "../api";
import { API_URL } from "../course-api";
import { DocumentSelect, Empty, ErrorNote, Loading, ModelNotice, readyDocuments, Source } from "../ui";

type Card = { front: string; back: string; citation: Citation | null };
type StudySet = {
  id: number; title: string;
  data: {
    summary: string; sections: { title: string; points: { text: string; citation: Citation | null }[] }[];
    flashcards: Card[]; glossary: { en: string; zh: string; explanation: string }[];
    covered_pages: number; total_pages: number;
  };
};

function Flashcards({ cards }: { cards: Card[] }) {
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const card = cards[index];
  const move = (step: number) => { setIndex((index + step + cards.length) % cards.length); setShown(false); };
  return (
    <div className="flashcard">
      <small>{index + 1} / {cards.length}</small>
      <p className="flash-front">{card.front}</p>
      {shown ? <><p>{card.back}</p><Source key={index} citation={card.citation} /></> : <button className="button secondary" type="button" onClick={() => setShown(true)}>显示答案</button>}
      <div className="row"><button className="text-button" type="button" onClick={() => move(-1)}>上一张</button><button className="text-button" type="button" onClick={() => move(1)}>下一张</button></div>
    </div>
  );
}

export default function Review({ course }: { course: Course }) {
  const { data, error, reload } = useGet<StudySet[]>(`/courses/${course.id}/study-sets`);
  const documents = readyDocuments(course.documents, ["lecture", "notes"]);
  const [chosen, setChosen] = useState<number | null>(null);
  const action = useAction();
  const documentId = chosen ?? documents[0]?.id ?? null;
  return (
    <>
      <section className="panel">
        <h2>生成复习资料</h2>
        <p className="muted">把一份课件整理成重点笔记、知识卡片和中英术语表，每条都带原文出处。</p>
        <ModelNotice>生成复习资料需要先连接你自己的大模型。</ModelNotice>
        {documents.length === 0 ? <Empty title="还没有可用的资料">先在“资料”里上传课件。</Empty> : (
          <div className="form-row">
            <DocumentSelect id="review-document" label="选择资料" documents={course.documents} prefer={["lecture", "notes"]} value={documentId} onChange={setChosen} />
            <button className="button primary" type="button" disabled={Boolean(action.busy)} onClick={() => void action.run("build", async () => { await send("POST", `/courses/${course.id}/study-sets`, { document_id: documentId }); reload(); })}>{action.busy === "build" ? "正在整理，约需一分钟…" : "生成"}</button>
          </div>
        )}
        <ErrorNote>{action.error || error}</ErrorNote>
      </section>
      {!data && !error && <Loading />}
      {data?.map((row, position) => (
        <details className="panel" key={row.id} open={position === 0}>
          <summary className="panel-summary">{row.title}</summary>
          <div className="row"><a className="text-button" href={`${API_URL}/study-sets/${row.id}/export`}>导出 Markdown</a>
            <button className="text-button danger-text" type="button" onClick={() => void action.run("delete", async () => { await send("DELETE", `/study-sets/${row.id}`); reload(); })}>删除</button></div>
          {row.data.covered_pages < row.data.total_pages && <p className="notice">文件较长，只整理到第 {row.data.covered_pages} 页，共 {row.data.total_pages} 页。</p>}
          <p>{row.data.summary}</p>
          {row.data.sections.map((section, index) => <section key={index}><h3>{section.title}</h3><ul className="evidence-list">{section.points.map((point, i) => <li key={i}><p>{point.text}</p><Source citation={point.citation} /></li>)}</ul></section>)}
          {row.data.flashcards.length > 0 && <><h3>知识卡片</h3><Flashcards cards={row.data.flashcards} /></>}
          {row.data.glossary.length > 0 && <><h3>中英术语</h3><div className="table-wrap"><table className="data-table"><thead><tr><th>英文</th><th>中文</th><th>解释</th></tr></thead><tbody>{row.data.glossary.map((term, index) => <tr key={index}><td>{term.en}</td><td>{term.zh}</td><td>{term.explanation}</td></tr>)}</tbody></table></div></>}
        </details>
      ))}
    </>
  );
}
