"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { daysUntil, formatDay, localToday, percent, send, useAction, useGet, type Task } from "./api";
import { PlusIcon } from "./icons";
import { Ring, type RingCard } from "./immersive/ring";
import { SCENES } from "./immersive/scenes";
import { startTimer, useImmersive } from "./immersive/store";
import type { Translate } from "./translate";
import { Dialog, Empty, ErrorNote, Loading, Shell } from "./ui";
import { TaskRow } from "./course/plan";
import { useT } from "./i18n";

type Dashboard = {
  courses: { id: number; name: string; exam_date: string | null; documents: number; tasks: number; tasks_done: number }[];
  today: Task[]; overdue: Task[];
  deadlines: { id: number; course_id: number; title: string; due_date: string; confirmed: boolean }[];
  weak_topics: { course_id: number; topic: string; accuracy: number; attempts: number }[];
  recent: { id: number; course_id: number; title: string }[];
};

/** More cards than this would hide each other in the circle; the rest go in the list below. */
const MOST_COURSE_CARDS = 6;

function countdown(day: string, t: Translate) {
  const days = daysUntil(day);
  return days === 0 ? t("今天") : days > 0 ? t("还有 {n} 天", { n: days }) : t("已结束");
}

function courseNote(course: Dashboard["courses"][number], t: Translate) {
  return [t("{n} 份资料", { n: course.documents }), course.exam_date && t("考试{when}", { when: countdown(course.exam_date, t) }), course.tasks > 0 && t("已完成 {done} / {tasks} 项任务", { done: course.tasks_done, tasks: course.tasks })]
    .filter(Boolean).join(t("，"));
}

export default function Home() {
  const t = useT();
  const router = useRouter();
  const layout = useImmersive((state) => state.settings.layout);
  const scene = useImmersive((state) => state.settings.scene);
  const stars = useImmersive((state) => state.settings.stars);
  const timer = useImmersive((state) => state.timer);
  const { data, error, reload } = useGet<Dashboard>(`/dashboard?today=${localToday()}`);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return action.setError(t("请填写课程名称。"));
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
  const openCreate = () => { setName(""); action.setError(""); setCreating(true); };
  const cards: RingCard[] = data ? [
    ...data.courses.slice(0, MOST_COURSE_CARDS).map((course) => ({
      key: `course-${course.id}`, href: `/courses/${course.id}`, title: course.name, label: t("打开 {name}", { name: course.name }), note: courseNote(course, t),
      progress: course.tasks ? course.tasks_done / course.tasks : undefined,
    })),
    ...data.weak_topics.slice(0, 1).map((item) => ({ key: "weak", href: `/courses/${item.course_id}?tab=practice`, title: t("薄弱知识点"), note: t("{topic}，正确率 {accuracy}", { topic: item.topic, accuracy: percent(item.accuracy) }) })),
    ...data.deadlines.slice(0, 1).map((item) => ({ key: "deadline", href: `/courses/${item.course_id}?tab=assignments`, title: t("近期截止"), note: `${item.title}${t("，")}${countdown(item.due_date, t)}` })),
    ...data.recent.slice(0, 1).map((item) => ({ key: "recent", href: `/courses/${item.course_id}?tab=ask&conversation=${item.id}`, title: t("继续上次的提问"), note: item.title })),
    { key: "focus", href: "/focus", title: t("专注计时"), note: t("给自己一段不被打扰的时间") },
    { key: "create", onClick: openCreate, title: t("新建课程"), note: t("上传课件，让它帮你读") },
    ...(data.courses.length < 3 ? [
      { key: "demo", onClick: loadDemo, title: t("示例课程"), note: t("不上传资料也能先看看效果") },
      { key: "models", href: "/models", title: t("连接大模型"), note: t("用你自己的账户生成回答") },
    ] : []),
  ] : [];
  const ring = layout === "ring";
  const showGrid = data && data.courses.length > (ring ? MOST_COURSE_CARDS : 0);
  return (
    <Shell active="home">
      <main className={`page-content home ${ring ? "home-ring" : "home-hero"}`}>
        {ring && data && <Ring cards={cards} label={t("课程和快捷入口")} />}
        <section className="hero">
          <h1>{t(SCENES[scene].line)}</h1><p className="hero-copy">{t(SCENES[scene].sub)}</p>
          <div className="row">
            <button className="button primary large" type="button" onClick={() => { startTimer(); router.push("/focus"); }}>{t("开始专注 {minutes} 分钟", { minutes: timer.minutes })}</button>
            <button className="button secondary large" type="button" onClick={openCreate}><PlusIcon width={18} height={18} /> {t("新建课程")}</button>
            <button className="button secondary large" type="button" disabled={Boolean(action.busy)} onClick={loadDemo}>{action.busy === "demo" ? t("正在准备…") : t("打开示例课程")}</button>
          </div>
          {!creating && <ErrorNote>{action.error}</ErrorNote>}
          {error && <div className="row"><ErrorNote>{error}</ErrorNote><button className="button secondary" type="button" onClick={reload}>{t("重试")}</button></div>}
        </section>
        {!data && !error && <Loading />}
        {data && (
          <section className="panel today">
            <div className="panel-head"><h2>{t("今天")}</h2><span className="star-count">{stars > 0 && t("已点亮 {n} 颗星", { n: stars })}</span></div>
            {data.overdue.length > 0 && <><h3 className="late">{t("已逾期")}</h3>{data.overdue.map((task) => <TaskRow key={task.id} task={task} onChange={reload} note={courseName(task.course_id)} />)}</>}
            {data.today.map((task) => <TaskRow key={task.id} task={task} onChange={reload} note={courseName(task.course_id)} />)}
            {data.today.length > 0 || data.overdue.length > 0
              ? <p className="muted">{t("完成一项，背景里就多一颗星。")}</p>
              : data.courses.length > 0
                ? <Empty title={t("今天没有安排")}>{t("进入一门课的“计划”，让系统按考试日期和薄弱点排一份。")}</Empty>
                : <Empty title={t("还没有课程")}>{t("新建一门课并上传资料，或者先打开示例课程看看效果。")}</Empty>}
          </section>
        )}
        {showGrid && (
          <section className="home-wide">
            <h2 className="section-title">{t("我的课程")}</h2>
            <div className="course-grid">
              {data.courses.slice(ring ? MOST_COURSE_CARDS : 0).map((course) => (
                <Link className="course-tile glass" key={course.id} href={`/courses/${course.id}`} aria-label={t("打开 {name}", { name: course.name })}>
                  <h3>{course.name}</h3>
                  <p>{courseNote(course, t)}</p>
                  {course.tasks > 0 && <progress value={course.tasks_done} max={course.tasks} aria-label={t("任务进度")} />}
                </Link>
              ))}
            </div>
          </section>
        )}
        {data && data.courses.length > 0 && (
          <div className="home-wide home-panels">
            <section className="panel">
              <h2>{t("近期截止")}</h2>
              {data.deadlines.length === 0 ? <p className="muted">{t("没有即将截止的作业。")}</p> : data.deadlines.map((item) => (
                <Link className="line-link" key={item.id} href={`/courses/${item.course_id}?tab=assignments`}><span>{item.title}</span><small>{formatDay(item.due_date, t)}{t("，")}{countdown(item.due_date, t)}{!item.confirmed && t("，待确认")}</small></Link>
              ))}
            </section>
            <section className="panel">
              <h2>{t("薄弱知识点")}</h2>
              {data.weak_topics.length === 0 ? <p className="muted">{t("同一知识点答过两题后，这里会显示正确率低于 60% 的内容。")}</p> : data.weak_topics.map((item) => (
                <Link className="line-link" key={`${item.course_id}-${item.topic}`} href={`/courses/${item.course_id}?tab=practice`}><span>{item.topic}</span><small>{t("正确率 {accuracy}，{attempts} 次作答", { accuracy: percent(item.accuracy), attempts: item.attempts })}</small></Link>
              ))}
            </section>
            {data.recent.length > 0 && <section className="panel"><h2>{t("最近提问")}</h2>{data.recent.map((item) => (
              <Link className="line-link" key={item.id} href={`/courses/${item.course_id}?tab=ask&conversation=${item.id}`}><span>{item.title}</span><small>{courseName(item.course_id)}</small></Link>
            ))}</section>}
          </div>
        )}
      </main>
      {creating && (
        <Dialog title={t("新建课程")} onClose={() => setCreating(false)}>
          <form className="stack" onSubmit={create}>
            <label className="field" htmlFor="course-name">{t("课程名称")}
              <input id="course-name" autoFocus maxLength={160} value={name} placeholder={t("例如：商业智能")} onChange={(event) => setName(event.target.value)} />
            </label>
            <ErrorNote>{action.error}</ErrorNote>
            <button className="button primary" type="submit" disabled={Boolean(action.busy)}>{action.busy ? t("正在创建…") : t("创建")}</button>
          </form>
        </Dialog>
      )}
    </Shell>
  );
}
