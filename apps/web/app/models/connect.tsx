"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useAction, useConnection, useGet } from "../api";
import { connectionHeaders, request, saveConnection } from "../course-api";
import { BackIcon } from "../icons";
import { ErrorNote, Shell } from "../ui";
import { findProvider, questionCost, yuan, type Catalogue } from "./providers";

const OTHER = "other";

export default function Connect({ id }: { id: string }) {
  const guide = findProvider(id)!;
  const connection = useConnection();
  const current = connection?.provider === id ? connection : null;
  const { data, error } = useGet<Catalogue>("/llm/providers");
  const models = data?.providers[id] ?? [];
  const [choice, setChoice] = useState("");
  const [custom, setCustom] = useState("");
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(true);
  const [tested, setTested] = useState("");
  const action = useAction();

  const known = !current || models.some((item) => item.id === current.model);
  const selected = choice || (known ? current?.model ?? models[0]?.id ?? "" : OTHER);
  const model = (selected === OTHER ? custom || (known ? "" : current?.model ?? "") : selected).trim();
  const usedKey = key.trim() || current?.key || "";

  function connect(event: FormEvent) {
    event.preventDefault();
    setTested("");
    if (!model) return action.setError("请选择或填写模型名称。");
    // Headers only carry plain characters, so catch a bad paste before sending it.
    if (!/^[\x21-\x7e]{8,500}$/.test(usedKey)) return action.setError("密钥格式不正确。请重新复制，不要带空格或中文。");
    void action.run("test", async () => {
      const next = { provider: id, model, key: usedKey };
      await request("/llm/test", { method: "POST", headers: connectionHeaders(next) });
      saveConnection(next, remember);
      setKey("");
      setTested(model);
    });
  }

  return (
    <Shell active="models">
      <main className="page-content">
        <Link className="back-link" href="/models"><BackIcon width={17} height={17} /> 返回模型列表</Link>
        <section className="page-heading"><div><h1>连接 {guide.name}</h1><p className="heading-copy">{guide.summary}</p></div></section>
        {!guide.mainland && <p className="notice">{guide.notes[0]}</p>}
        <div className="split">
          <section className="panel">
            <h2>开通和充值</h2>
            <ol className="steps">
              {guide.steps.map((step) => (
                <li key={step.title}><h3>{step.title}</h3><p>{step.text}</p>
                  {step.link && <a className="text-button" href={step.link.href} target="_blank" rel="noopener noreferrer">{step.link.label}<span className="sr-only">（在新标签页打开）</span> ↗</a>}</li>
              ))}
              <li><h3>填写密钥</h3><p>回到这个页面，把密钥粘贴到“填写密钥”里，再点“测试并连接”。</p></li>
            </ol>
            <h3>注意</h3>
            <ul>{guide.notes.slice(guide.mainland ? 0 : 1).map((note) => <li key={note}>{note}</li>)}<li>不要把密钥发给别人。怀疑泄露时，到服务商的网站删除它，再新建一个。</li></ul>
          </section>
          <div className="stack">
            <form className="panel stack" onSubmit={connect}>
              <h2>填写密钥</h2>
              <label className="field" htmlFor="model">模型
                <select id="model" value={selected} onChange={(event) => { setChoice(event.target.value); setTested(""); }}>
                  {models.map((item) => <option key={item.id} value={item.id}>{item.id}（{item.note}）</option>)}
                  <option value={OTHER}>填写其他模型名称</option>
                </select>
              </label>
              {selected === OTHER && <label className="field" htmlFor="custom-model">模型名称
                <input id="custom-model" autoComplete="off" spellCheck={false} maxLength={100} value={custom || (known ? "" : current?.model ?? "")} onChange={(event) => setCustom(event.target.value)} /></label>}
              <label className="field" htmlFor="api-key">API 密钥
                <input id="api-key" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(event) => { setKey(event.target.value); setTested(""); }}
                  placeholder={current ? "已保存，不更换可以留空" : "粘贴你的密钥"} /></label>
              <label className="inline-field"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> 在这个浏览器里记住密钥</label>
              <p className="muted">{remember ? "使用公共电脑时，请取消勾选。" : "关闭这个标签页后，需要重新填写密钥。"}</p>
              <ErrorNote>{action.error || error}</ErrorNote>
              {tested && <p className="good-note" role="status">连接成功，正在使用 {tested}。<Link className="text-button" href="/">回到学习工作台</Link></p>}
              <div className="row">
                <button className="button primary" type="submit" disabled={Boolean(action.busy) || !usedKey}>{action.busy ? "正在测试…" : "测试并连接"}</button>
                {current && <button className="button secondary" type="button" disabled={Boolean(action.busy)} onClick={() => { saveConnection(null); setTested(""); }}>断开并删除密钥</button>}
              </div>
              <p className="muted">测试会发送一条很短的消息，可能产生极少的费用。</p>
            </form>
            {data && (
              <section className="panel">
                <h2>大概要花多少钱</h2>
                <div className="table-wrap"><table className="data-table numbers"><thead><tr><th>模型</th><th>问一个问题</th></tr></thead>
                  <tbody>{models.map((item) => <tr key={item.id}><td>{item.id}<small>每百万 Token 输入 {+item.input_price.toFixed(2)} 元，输出 {+item.output_price.toFixed(2)} 元</small></td><td>{yuan(questionCost(item))}</td></tr>)}</tbody></table></div>
                <p className="muted">这是估算，美元按 1 比 7 折算。价格查询于 {data.checked_on}，以官网为准。生成笔记和练习会读取整份资料，费用通常是提问的几倍。</p>
              </section>
            )}
            <section className="panel">
              <h2>密钥和资料去了哪里</h2>
              <ul><li>密钥保存在这个浏览器里。使用 AI 功能时，它会经过 CourseMate 的后端转给{guide.name}，后端不保存。</li>
                <li>你的问题和用到的资料内容会发送给{guide.name}。</li></ul>
            </section>
          </div>
        </div>
      </main>
    </Shell>
  );
}
