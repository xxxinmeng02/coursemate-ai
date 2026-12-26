"use client";

import Link from "next/link";
import { useEffect } from "react";
import { daysUntil, useGet, type Course } from "../api";
import { useT } from "../i18n";
import { BackIcon } from "../icons";
import { ErrorNote, Loading, Shell } from "../ui";
import Ask from "./ask";
import Assignments from "./assignments";
import Materials from "./materials";
import Plan from "./plan";
import Practice from "./practice";
import Review from "./review";
import { TABS, type Tab } from "./tabs";

export default function Workspace({ courseId, tab, conversation }: { courseId: number; tab: Tab; conversation: number | null }) {
  const t = useT();
  const { data: course, error, status, reload } = useGet<Course>(`/courses/${courseId}`);
  const processing = course?.documents.some((item) => item.processing_state === "processing") ?? false;

  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(reload, 2000);
    return () => clearInterval(timer);
  }, [processing, reload]);

  return (
    <Shell active="home">
      <main className="page-content detail-content">
        <Link className="back-link" href="/"><BackIcon width={17} height={17} /> {t("返回工作台")}</Link>
        {!course && !error && <Loading />}
        {error && <div className="stack"><ErrorNote>{status === 404 ? t("这门课不存在，可能已经删除。") : error}</ErrorNote>
          {status !== 404 && <button className="button secondary" type="button" onClick={reload}>{t("重试")}</button>}</div>}
        {course && (
          <div className="course-layout">
            <aside className="course-rail glass">
              <h1 className="course-title">{course.name}</h1>
              {course.exam_date && daysUntil(course.exam_date) >= 0 && <p className="course-exam">{daysUntil(course.exam_date) ? t("考试还有 {n} 天", { n: daysUntil(course.exam_date) }) : t("今天考试")}</p>}
              <nav className="rail-links" aria-label={t("课程功能")}>
                {(Object.keys(TABS) as Tab[]).map((key) => (
                  <Link key={key} href={`/courses/${courseId}?tab=${key}`} aria-current={key === tab ? "page" : undefined}>{t(TABS[key])}</Link>
                ))}
              </nav>
            </aside>
            <div className="course-body">
              {tab === "materials" && <Materials course={course} reload={reload} />}
              {tab === "ask" && <Ask key={conversation ?? "new"} course={course} initial={conversation} />}
              {tab === "assignments" && <Assignments course={course} />}
              {tab === "review" && <Review course={course} />}
              {tab === "practice" && <Practice course={course} />}
              {tab === "plan" && <Plan course={course} reload={reload} />}
            </div>
          </div>
        )}
      </main>
    </Shell>
  );
}
