"use client";

import { useState } from "react";
import { formatDay, localToday, send, useAction, useGet, type Course, type Task } from "../api";
import { dimStar, lightStar } from "../immersive/store";
import { Empty, ErrorNote, Loading } from "../ui";

type Entry = { title: string; kind: Task["kind"]; minutes: number; scheduled_date: string; reason: string | null; task_id: number | null };
type Proposal = { entries: Entry[]; dropped: { title: string; minutes: number; reason: string }[]; weak_topics: string[] };

export function TaskRow({ task, onChange, note }: { task: Task; onChange: () => void; note?: string }) {
  const action = useAction();

  /** Each finished task becomes a star in the background. */
  function mark(box: HTMLInputElement) {
    const done = box.checked;
    void action.run("done", async () => {
      await send("PATCH", `/tasks/${task.id}`, { done });
      if (done) lightStar(box);
      else dimStar();
      onChange();
    });
  }

  return (
    <div className="task-row">
      <label><input type="checkbox" checked={task.done} disabled={Boolean(action.busy)} onChange={(event) => mark(event.target)} />
        <span><span className={task.done ? "done" : ""}>{task.title}</span><small>{[`${task.minutes} 分钟`, note, task.reason].filter(Boolean).join(" · ")}</small></span></label>
      <button className="text-button danger-text" type="button" aria-label={`删除任务 ${task.title}`} onClick={() => void action.run("delete", async () => { await send("DELETE", `/tasks/${task.id}`); onChange(); })}>删除</button>
      <ErrorNote>{action.error}</ErrorNote>
    </div>
  );
}

function byDay<T extends { scheduled_date: string | null }>(items: T[]) {
  const days = new Map<string, T[]>();
  for (const item of items) {
    const key = item.scheduled_date ?? "";
    days.set(key, [...(days.get(key) ?? []), item]);
  }
  return [...days].sort(([a], [b]) => (a || "9999").localeCompare(b || "9999"));
}

export default function Plan({ course, reload }: { course: Course; reload: () => void }) {
  const tasks = useGet<Task[]>(`/courses/${course.id}/tasks`);
  const [exam, setExam] = useState(course.exam_date ?? "");
  const [minutes, setMinutes] = useState(course.daily_minutes);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [title, setTitle] = useState("");
  const action = useAction();
  const today = localToday();

  function preview() {
    void action.run("preview", async () => {
      await send("PATCH", `/courses/${course.id}`, { exam_date: exam || null, daily_minutes: minutes });
      reload();
      setProposal(await send<Proposal>("POST", `/courses/${course.id}/plan/preview?today=${today}`));
    });
  }

  function change(entry: Entry, patch: Partial<Entry> | null) {
    if (!proposal) return;
    setProposal({ ...proposal, entries: proposal.entries.flatMap((item) => item !== entry ? [item] : patch ? [{ ...item, ...patch }] : []) });
  }

  return (
    <>
      <section className="panel">
        <h2>安排学习计划</h2>
        <p className="muted">先排有截止日期的作业，再补薄弱知识点，最后过一遍课件。你确认之前不会改动现有计划。</p>
        <form className="form-row" onSubmit={(event) => { event.preventDefault(); preview(); }}>
          <label className="field narrow" htmlFor="exam-date">考试日期<input id="exam-date" type="date" min={today} value={exam} onChange={(event) => setExam(event.target.value)} /></label>
          <label className="field narrow" htmlFor="daily-minutes">每天可用分钟数<input id="daily-minutes" type="number" required min={15} max={600} value={minutes || ""} onChange={(event) => setMinutes(Number(event.target.value))} /></label>
          <button className="button primary" type="submit" disabled={Boolean(action.busy)}>{tasks.data?.some((task) => task.scheduled_date) ? "按最新情况重排" : "生成计划"}</button>
        </form>
        {!exam && <p className="muted">没有填考试日期时，按未来两周安排。</p>}
        <ErrorNote>{action.error || tasks.error}</ErrorNote>
      </section>

      {proposal && (
        <section className="panel proposal">
          <h2>新计划，等你确认</h2>
          {proposal.weak_topics.length > 0 && <p>这次加强了：{proposal.weak_topics.join("、")}</p>}
          {proposal.dropped.length > 0 && <div className="notice"><p>时间不够，下面这些没有排进去。可以增加每天的时间，或者自己决定放弃哪些。</p><ul>{proposal.dropped.map((item, index) => <li key={index}>{item.title}（{item.minutes} 分钟）：{item.reason}</li>)}</ul></div>}
          {proposal.entries.length === 0 && <Empty title="没有可以安排的内容">先上传课件或确认一份作业。</Empty>}
          {byDay(proposal.entries).map(([day, items]) => (
            <div className="day" key={day}><h3>{formatDay(day)} <small>{items.reduce((sum, item) => sum + item.minutes, 0)} 分钟</small></h3>
              {items.map((item) => <div className="task-row" key={proposal.entries.indexOf(item)}><span><span>{item.title}</span><small>{item.minutes} 分钟 · {item.reason}</small></span>
                <span className="row"><input type="date" aria-label={`${item.title} 的日期`} min={today} value={item.scheduled_date} onChange={(event) => { if (event.target.value) change(item, { scheduled_date: event.target.value }); }} />
                  <button className="text-button danger-text" type="button" onClick={() => change(item, null)}>不安排</button></span></div>)}
            </div>
          ))}
          <div className="row">
            <button className="button primary" type="button" disabled={!proposal.entries.length || Boolean(action.busy)} onClick={() => void action.run("confirm", async () => { await send("POST", `/courses/${course.id}/plan/confirm`, { entries: proposal.entries }); setProposal(null); tasks.reload(); })}>确认计划</button>
            <button className="button secondary" type="button" onClick={() => setProposal(null)}>放弃</button>
          </div>
        </section>
      )}

      <section className="panel">
        <h2>任务清单</h2>
        {!tasks.data && !tasks.error && <Loading />}
        {tasks.data?.length === 0 && <Empty title="还没有任务">生成计划，或者在下面自己加一条。</Empty>}
        {tasks.data && byDay(tasks.data).map(([day, items]) => (
          <div className="day" key={day}><h3>{day ? formatDay(day) : "还没安排日期"}{day && day < today && items.some((item) => !item.done) && <span className="tag tag-warn">有逾期</span>}</h3>
            {items.map((task) => <TaskRow key={task.id} task={task} onChange={tasks.reload} />)}</div>
        ))}
        <form className="form-row" onSubmit={(event) => { event.preventDefault(); void action.run("add", async () => { await send("POST", `/courses/${course.id}/tasks`, { title: title.trim(), minutes: 30 }); setTitle(""); tasks.reload(); }); }}>
          <label className="field" htmlFor="new-task">添加任务（默认 30 分钟）<input id="new-task" maxLength={300} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <button className="button secondary" type="submit" disabled={!title.trim() || Boolean(action.busy)}>添加</button>
        </form>
      </section>
    </>
  );
}
