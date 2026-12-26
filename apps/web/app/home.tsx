"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { daysUntil, formatDay, localToday, percent, send, useAction, useGet, type Task } from "./api";
import { PlusIcon } from "./icons";
import { Dialog, Empty, ErrorNote, Loading, Shell } from "./ui";
import { TaskRow } from "./course/plan";

type Dashboard = {
  courses: { id: number; name: string; exam_date: string | null; documents: number; tasks: number; tasks_done: number }[];
  today: Task[]; overdue: Task[];
  deadlines: { id: number; course_id: number; title: string; due_date: string; confirmed: boolean }[];
  weak_topics: { course_id: number; topic: string; accuracy: number; attempts: number }[];
  recent: { id: number; course_id: number; title: string }[];
};

function countdown(day: string) {
  const days = daysUntil(day);
  return days === 0 ? "今天" : days > 0 ? `还有 ${days} 天` : "已结束";
}

export default function Home() {
  const router = useRouter();
  const { data, error, reload } = useGet<Dashboard>(`/dashboard?today=${localToday()}`);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return action.setError("请填写课程名称。");
    void action.run("create", async () => {
      const course = await send<{ id: number }>("POST", "/courses", { name: name.trim() });
      router.push(`/courses/${course.id}`);
    });
  }

  function loadDemo() {
    void action.run("demo", async () => {
      const course = await send<{ id: number }>("POST", "/demo-course");
      router.push(`/courses/${course.id}`);
    });
  }

  const courseName = (id: number) => data?.courses.find((course) => course.id === id)?.name ?? "";
  return (
    <Shell active="home">
      <main className="page-content">
        <section className="page-heading">
          <div><h1>学习工作台</h1><p className="heading-copy">今天该做什么、哪里还不熟，都从这里开始。</p></div>
          <div className="row">
            <button className="button secondary" type="button" disabled={Boolean(action.busy)} onClick={loadDemo}>{action.busy === "demo" ? "正在准备…" : "打开示例课程"}</button>
            <button className="button primary" type="button" onClick={() => { setName(""); action.setError(""); setCreating(true); }}><PlusIcon width={18} height={18} /> 新建课程</button>
          </div>
        </section>
        {!creating && <ErrorNote>{action.error}</ErrorNote>}
        {error && <div className="row"><ErrorNote>{error}</ErrorNote><button className="button secondary" type="button" onClick={reload}>重试</button></div>}
        {!data && !error && <Loading />}
        {data && data.courses.length === 0 && (
          <Empty title="还没有课程">新建一门课并上传资料，或者先打开示例课程看看效果。</Empty>
        )}
        {data && data.courses.length > 0 && (
          <>
            <div className="split">
              <section className="panel">
                <h2>今天</h2>
                {data.overdue.length > 0 && <><h3 className="late">已逾期</h3>{data.overdue.map((task) => <TaskRow key={task.id} task={task} onChange={reload} note={courseName(task.course_id)} />)}</>}
                {data.today.map((task) => <TaskRow key={task.id} task={task} onChange={reload} note={courseName(task.course_id)} />)}
                {data.today.length === 0 && data.overdue.length === 0 && <Empty title="今天没有安排">进入一门课的“计划”，让系统按考试日期和薄弱点排一份。</Empty>}
              </section>
              <div className="stack">
                <section className="panel">
                  <h2>近期截止</h2>
                  {data.deadlines.length === 0 ? <p className="muted">没有即将截止的作业。</p> : data.deadlines.map((item) => (
                    <Link className="line-link" key={item.id} href={`/courses/${item.course_id}?tab=assignments`}><span>{item.title}</span><small>{formatDay(item.due_date)}，{countdown(item.due_date)}{!item.confirmed && "，待确认"}</small></Link>
                  ))}
                </section>
                <section className="panel">
                  <h2>薄弱知识点</h2>
                  {data.weak_topics.length === 0 ? <p className="muted">同一知识点答过两题后，这里会显示正确率低于 60% 的内容。</p> : data.weak_topics.map((item) => (
                    <Link className="line-link" key={`${item.course_id}-${item.topic}`} href={`/courses/${item.course_id}?tab=practice`}><span>{item.topic}</span><small>正确率 {percent(item.accuracy)}，{item.attempts} 次作答</small></Link>
                  ))}
                </section>
                {data.recent.length > 0 && <section className="panel"><h2>最近提问</h2>{data.recent.map((item) => (
                  <Link className="line-link" key={item.id} href={`/courses/${item.course_id}?tab=ask&conversation=${item.id}`}><span>{item.title}</span><small>{courseName(item.course_id)}</small></Link>
                ))}</section>}
              </div>
            </div>
            <h2 className="section-title">我的课程</h2>
            <section className="course-grid" aria-label={`${data.courses.length} 门课程`}>
              {data.courses.map((course) => (
                <Link className="course-tile" key={course.id} href={`/courses/${course.id}`} aria-label={`打开 ${course.name}`}>
                  <h3>{course.name}</h3>
                  <p>{course.documents} 份资料{course.exam_date && `，考试${countdown(course.exam_date)}`}</p>
                  {course.tasks > 0 && <><progress value={course.tasks_done} max={course.tasks} aria-label="任务进度" /><small>已完成 {course.tasks_done} / {course.tasks} 项任务</small></>}
                </Link>
              ))}
            </section>
          </>
        )}
      </main>
      {creating && (
        <Dialog title="新建课程" onClose={() => setCreating(false)}>
          <form className="stack" onSubmit={create}>
            <label className="field" htmlFor="course-name">课程名称
              <input id="course-name" autoFocus maxLength={160} value={name} placeholder="例如：商业智能" onChange={(event) => setName(event.target.value)} />
            </label>
            <ErrorNote>{action.error}</ErrorNote>
            <button className="button primary" type="submit" disabled={Boolean(action.busy)}>{action.busy ? "正在创建…" : "创建"}</button>
          </form>
        </Dialog>
      )}
    </Shell>
  );
}
