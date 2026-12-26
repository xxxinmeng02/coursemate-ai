"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useGet, type Course } from "../api";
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
        <Link className="back-link" href="/"><BackIcon width={17} height={17} /> 返回工作台</Link>
        {!course && !error && <Loading />}
        {error && <div className="stack"><ErrorNote>{status === 404 ? "这门课不存在，可能已经删除。" : error}</ErrorNote>
          {status !== 404 && <button className="button secondary" type="button" onClick={reload}>重试</button>}</div>}
        {course && (
          <>
            <h1 className="course-title">{course.name}</h1>
            <nav className="tabs" aria-label="课程功能">
              {(Object.keys(TABS) as Tab[]).map((key) => (
                <Link key={key} href={`/courses/${courseId}?tab=${key}`} aria-current={key === tab ? "page" : undefined}>{TABS[key]}</Link>
              ))}
            </nav>
            {tab === "materials" && <Materials course={course} reload={reload} />}
            {tab === "ask" && <Ask key={conversation ?? "new"} course={course} initial={conversation} />}
            {tab === "assignments" && <Assignments course={course} />}
            {tab === "review" && <Review course={course} />}
            {tab === "practice" && <Practice course={course} />}
            {tab === "plan" && <Plan course={course} reload={reload} />}
          </>
        )}
      </main>
    </Shell>
  );
}
