"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useAccount } from "./account";
import { send, useAction } from "./api";
import type { Account } from "./course-api";
import { BookIcon } from "./icons";
import { ErrorNote } from "./ui";

const MIN_PASSWORD = 8; // The API checks this too.

export function AccountForm({ mode, next }: { mode: "login" | "register"; next?: string }) {
  const { waitingCourses, signedIn } = useAccount();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const action = useAction();
  const registering = mode === "register";
  const query = next ? `?next=${encodeURIComponent(next)}` : "";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (registering && password.length < MIN_PASSWORD) return action.setError("密码至少要 8 个字符。");
    if (registering && password !== repeated) return action.setError("两次输入的密码不一样。");
    void action.run("submit", async () => signedIn(await send<Account>("POST", `/auth/${mode}`, { email, password })));
  }

  return (
    <main className="entrance">
      <form className="panel stack" onSubmit={submit}>
        <p className="brand"><span className="brand-mark"><BookIcon width={21} height={21} /></span>CourseMate AI</p>
        <div>
          <h1>{registering ? "注册账号" : "登录"}</h1>
          <p className="muted">{registering ? "每个人用自己的账号，其他同学看不到你的课程、资料和提问。" : "登录后继续你自己的课程。"}</p>
        </div>
        {registering && waitingCourses !== null && waitingCourses > 0 && <p className="notice">这是第一个账号。这里已有的 {waitingCourses} 门课程会归到这个账号，所以请由课程的主人来注册。</p>}
        <label className="field" htmlFor="email">邮箱
          <input id="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="field" htmlFor="password">密码
          <input id="password" type="password" autoComplete={registering ? "new-password" : "current-password"} required maxLength={128} value={password}
            placeholder={registering ? "至少 8 个字符" : undefined} onChange={(event) => setPassword(event.target.value)} /></label>
        {registering && <label className="field" htmlFor="repeated">再输入一次密码
          <input id="repeated" type="password" autoComplete="new-password" required maxLength={128} value={repeated} onChange={(event) => setRepeated(event.target.value)} /></label>}
        <ErrorNote>{action.error}</ErrorNote>
        <button className="button primary large" type="submit" disabled={Boolean(action.busy)}>{action.busy ? "请稍等…" : registering ? "注册并登录" : "登录"}</button>
        <p className="muted">{registering ? <>已经有账号？<Link className="text-button" href={`/login${query}`}>去登录</Link></> : <>还没有账号？<Link className="text-button" href={`/register${query}`}>注册一个</Link></>}</p>
        <p className="muted">{registering ? "现在还不能自己找回密码，请把密码记好。" : "忘记密码时，请联系网站的管理者重新设置。"}</p>
      </form>
    </main>
  );
}
