"use client";

import { useEffect, useState } from "react";
import { localToday, useGet, type Task } from "../api";
import { pauseTimer, resetTimer, startTimer, useImmersive } from "../immersive/store";
import { Shell } from "../ui";

const LENGTHS = [15, 25, 45];
const IDLE_MS = 4000;
const two = (value: number) => String(value).padStart(2, "0");

/** True after a few seconds without the pointer or the keyboard, so only the clock stays on screen. */
function useIdle(active: boolean) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), IDLE_MS);
    };
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("keydown", wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("keydown", wake);
    };
  }, [active]);
  return active && idle;
}

export default function Focus() {
  const timer = useImmersive((state) => state.timer);
  const { data } = useGet<{ today: Task[]; overdue: Task[] }>(`/dashboard?today=${localToday()}`);
  const [chosen, setChosen] = useState("");
  const idle = useIdle(timer.running);
  const tasks = data ? [...data.overdue, ...data.today].filter((task) => !task.done) : [];

  useEffect(() => {
    const page = document.documentElement;
    page.toggleAttribute("data-idle", idle);
    return () => page.removeAttribute("data-idle");
  }, [idle]);

  return (
    <Shell active="focus">
      <main className="focus">
        <h1 className="sr-only">专注</h1>
        {tasks.length > 0 && (
          <label className="focus-task">这一轮要做
            <select value={chosen} onChange={(event) => setChosen(event.target.value)}>
              <option value="">自己决定</option>
              {tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
            </select>
          </label>
        )}
        <p className="clock" role="timer">{two(Math.floor(timer.left / 60))}:{two(timer.left % 60)}</p>
        <div className="row">
          <button className="button primary large" type="button" onClick={timer.running ? pauseTimer : startTimer}>
            {timer.running ? "暂停" : timer.left < timer.minutes * 60 ? "继续" : "开始"}</button>
          <button className="button secondary large" type="button" onClick={() => resetTimer()}>重新计时</button>
        </div>
        <div className="segmented" role="group" aria-label="时长">{LENGTHS.map((minutes) => (
          <button key={minutes} type="button" aria-pressed={timer.minutes === minutes} onClick={() => resetTimer(minutes)}>{minutes} 分钟</button>))}</div>
        <p className="focus-note" role="status">{timer.rounds > 0 && !timer.running && `完成了 ${timer.rounds} 轮，天上多了 ${timer.rounds} 颗星。`}</p>
      </main>
    </Shell>
  );
}
