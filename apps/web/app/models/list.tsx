"use client";

import Link from "next/link";
import { useConnection, useGet } from "../api";
import { saveConnection } from "../course-api";
import { ErrorNote, Shell } from "../ui";
import { findProvider, PROVIDERS, questionCost, yuan, type Catalogue, type ProviderGuide } from "./providers";

export default function ModelList() {
  const connection = useConnection();
  const { data, error } = useGet<Catalogue>("/llm/providers");

  function card(item: ProviderGuide) {
    const cheapest = data?.providers[item.id]?.[0];
    const connected = connection?.provider === item.id;
    return (
      <Link className={`provider-card ${connected ? "connected" : ""}`} href={`/models/${item.id}`} key={item.id}>
        <span><strong>{item.name}</strong> <small>{item.company}</small></span>
        <span className="provider-tags">
          {connected && <span className="tag tag-good">正在使用</span>}
          {item.free && <span className="tag">{item.free}</span>}
        </span>
        <p>{item.summary}</p>
        {cheapest && <small>问一个问题{yuan(questionCost(cheapest))}（{cheapest.id}）</small>}
        <span className="provider-action">{connected ? "查看或更换" : "查看教程并连接"}</span>
      </Link>
    );
  }

  return (
    <Shell active="models">
      <main className="page-content">
        <section className="page-heading">
          <div><h1>连接大模型</h1>
            <p className="heading-copy">AI 功能使用你自己的模型账户。你在服务商那里充值，费用由服务商收取，CourseMate 不经手付款。</p></div>
        </section>
        {connection && (
          <section className="panel panel-head">
            <div><h2>正在使用 {findProvider(connection.provider)?.name}</h2><p className="muted">{connection.model}</p></div>
            <button className="button secondary" type="button" onClick={() => saveConnection(null)}>断开并删除密钥</button>
          </section>
        )}
        <div className="split">
          <section className="panel"><h2>不连接也能用</h2><ul><li>上传和阅读资料</li><li>查找原文段落</li><li>做已有的练习题（简答题除外）</li><li>生成学习计划</li></ul></section>
          <section className="panel"><h2>连接后才能用</h2><ul><li>根据资料回答问题</li><li>拆解作业要求</li><li>生成笔记、知识卡片和练习题</li><li>批改简答题</li></ul></section>
        </div>
        <ErrorNote>{error}</ErrorNote>
        <h2 className="section-title">中国大陆可以使用</h2>
        <div className="provider-grid">{PROVIDERS.filter((item) => item.mainland).map(card)}</div>
        <h2 className="section-title">仅限官方支持的地区</h2>
        <p className="muted">这三家的官方支持地区不包括中国大陆和香港。</p>
        <div className="provider-grid">{PROVIDERS.filter((item) => !item.mainland).map(card)}</div>
        {data && <p className="muted price-note">费用按每个问题输入约 3000 Token、输出约 700 Token 估算，美元按 1 比 7 折算。价格查询于 {data.checked_on}，以服务商官网为准。</p>}
      </main>
    </Shell>
  );
}
