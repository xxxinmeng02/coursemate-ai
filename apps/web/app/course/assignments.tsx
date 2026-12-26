"use client";

import { useState } from "react";
import { daysUntil, formatDay, send, useAction, useGet, type Citation, type Course } from "../api";
import { useT } from "../i18n";
import { DocumentSelect, Empty, ErrorNote, Loading, ModelNotice, readyDocuments, Source } from "../ui";

type Assignment = {
  id: number; title: string; due_date: string | null; confirmed: boolean;
  data: {
    due_text: string | null; weight: string | null; submission_format: string | null;
    requirements: { text: string; covered: boolean; citation: Citation | null }[];
    rubric: { criterion: string; weight: string | null; description: string; citation: Citation | null }[];
    tasks: { title: string; minutes: number }[]; focus: string[]; ambiguities: string[];
    covered_pages: number; total_pages: number;
  };
};

function Confirm({ row, onDone }: { row: Assignment; onDone: () => void }) {
  const t = useT();
  const [due, setDue] = useState(row.due_date ?? "");
  const [tasks, setTasks] = useState(row.data.tasks.map((task, key) => ({ ...task, key })));
  const action = useAction();
  const usable = tasks.filter((task) => task.title.trim());
  return (
    <form className="confirm-box" onSubmit={(event) => {
      event.preventDefault();
      void action.run("confirm", async () => {
        await send("POST", `/assignments/${row.id}/confirm`, { due_date: due || null, tasks: usable.map(({ title, minutes }) => ({ title: title.trim(), minutes })) });
        onDone();
      });
    }}>
      <h3>{t("确认截止日期和步骤")}</h3>
      <label className="field narrow" htmlFor={`due-${row.id}`}>{t("截止日期")}
        <input id={`due-${row.id}`} type="date" value={due} onChange={(event) => setDue(event.target.value)} />
      </label>
      <p className="muted">{row.data.due_text ? t("原文写的是：{due_text}", { due_text: row.data.due_text }) : t("原文没有写明截止日期，请自己补上。")}</p>
      {tasks.map((task, index) => (
        <div className="edit-task" key={task.key}>
          <input aria-label={t("步骤 {n}", { n: index + 1 })} maxLength={300} value={task.title} onChange={(event) => setTasks(tasks.map((item) => item.key === task.key ? { ...item, title: event.target.value } : item))} />
          <label><input aria-label={t("步骤 {n} 的分钟数", { n: index + 1 })} type="number" required min={10} max={600} value={task.minutes || ""} onChange={(event) => setTasks(tasks.map((item) => item.key === task.key ? { ...item, minutes: Number(event.target.value) } : item))} /> {t("分钟")}</label>
          <button className="text-button" type="button" onClick={() => setTasks(tasks.filter((item) => item.key !== task.key))}>{t("去掉")}</button>
        </div>
      ))}
      <ErrorNote>{action.error}</ErrorNote>
      <button className="button primary" type="submit" disabled={!usable.length || Boolean(action.busy)}>{t("加入任务清单")}</button>
    </form>
  );
}

export default function Assignments({ course }: { course: Course }) {
  const t = useT();
  const { data, error, reload } = useGet<Assignment[]>(`/courses/${course.id}/assignments`);
  const documents = readyDocuments(course.documents, ["assignment"]);
  const [chosen, setChosen] = useState<number | null>(null);
  const action = useAction();
  const documentId = chosen ?? documents[0]?.id ?? null;
  return (
    <>
      <section className="panel">
        <h2>{t("拆解作业要求")}</h2>
        <p className="muted">{t("找出要求、评分标准和截止日期，再拆成步骤。它帮你看懂题目，不会替你写作业。")}</p>
        <ModelNotice>{t("拆解作业需要先连接你自己的大模型。")}</ModelNotice>
        {documents.length === 0 ? <Empty title={t("还没有可用的资料")}>{t("先在“资料”里上传作业要求。")}</Empty> : (
          <div className="form-row">
            <DocumentSelect id="assignment-document" label={t("作业要求文件")} documents={course.documents} prefer={["assignment"]} value={documentId} onChange={setChosen} />
            <button className="button primary" type="button" disabled={Boolean(action.busy)} onClick={() => void action.run("analyze", async () => { await send("POST", `/courses/${course.id}/assignments`, { document_id: documentId }); reload(); })}>{action.busy === "analyze" ? t("正在分析…") : t("开始分析")}</button>
          </div>
        )}
        <ErrorNote>{action.error || error}</ErrorNote>
      </section>
      {!data && !error && <Loading />}
      {data?.map((row) => {
        const missed = row.data.requirements.filter((item) => !item.covered);
        return (
          <section className="panel" key={row.id}>
            <div className="panel-head"><div><h2>{row.title}</h2>
              <p className="muted">{[row.due_date && t(daysUntil(row.due_date) >= 0 ? "{day}截止，还有 {n} 天" : "{day}截止", { day: formatDay(row.due_date, t), n: daysUntil(row.due_date) }), row.data.weight && t("占总成绩 {weight}", { weight: row.data.weight }), row.data.submission_format].filter(Boolean).join(" · ")}</p></div>
              <button className="text-button danger-text" type="button" onClick={() => { if (action.busy) return; void action.run("delete", async () => { await send("DELETE", `/assignments/${row.id}`); reload(); }); }}>{row.confirmed ? t("删除作业和任务") : t("删除")}</button>
            </div>
            {row.data.covered_pages < row.data.total_pages && <p className="notice">{t("文件较长，只分析到第 {covered_pages} 页，共 {total_pages} 页。", { covered_pages: row.data.covered_pages, total_pages: row.data.total_pages })}</p>}
            {missed.length > 0 && <p className="notice">{t("有 {n} 条要求没有对应的步骤，下面已标出，确认前请补上。", { n: missed.length })}</p>}
            <h3>{t("要求")}</h3>
            <ul className="evidence-list">{row.data.requirements.map((item, index) => <li key={index}><p>{item.text} {!item.covered && <span className="tag tag-warn">{t("步骤未覆盖")}</span>}</p><Source citation={item.citation} /></li>)}</ul>
            {row.data.rubric.length > 0 && <><h3>{t("评分标准")}</h3><ul className="evidence-list">{row.data.rubric.map((item, index) => <li key={index}><p><strong>{item.criterion}{item.weight && ` ${item.weight}`}</strong> {item.description}</p><Source citation={item.citation} /></li>)}</ul></>}
            {row.data.focus.length > 0 && <><h3>{t("得分重点")}</h3><ul>{row.data.focus.map((text, index) => <li key={index}>{text}</li>)}</ul></>}
            {row.data.ambiguities.length > 0 && <><h3>{t("建议向老师确认")}</h3><ul>{row.data.ambiguities.map((text, index) => <li key={index}>{text}</li>)}</ul></>}
            {row.confirmed ? <p className="good-note">{t("已加入任务清单。去“计划”里安排到每一天。")}</p> : <Confirm row={row} onDone={reload} />}
          </section>
        );
      })}
    </>
  );
}
