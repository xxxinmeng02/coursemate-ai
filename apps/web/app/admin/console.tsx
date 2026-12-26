"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount } from "../account";
import { pageLabel, percent, send, useAction, useGet, useModel } from "../api";
import { useT } from "../i18n";
import type { Translate } from "../translate";
import { Empty, ErrorNote, Loading, ModelNotice, RichText, Shell } from "../ui";

const TABS = { evals: "效果评测", cases: "问题案例", usage: "使用情况", prompts: "提示词版本" };
const FAILURES: Record<string, string> = {
  unsorted: "待分类", retrieval: "没找到原文", citation: "引用不对", unsupported: "说了资料里没有的", incomplete: "漏了要点",
  over_refusal: "该答没答", should_refuse: "该拒没拒", expression: "表达不清", system: "系统出错", feature_request: "新需求",
};
const FEATURES: Record<string, string> = {
  answer: "回答问题", rewrite: "改写问题", assignment: "拆解作业", study: "复习资料", quiz: "出题", grade: "批改简答",
  eval_answer: "评测：回答", eval_judge: "评测：打分", connection_test: "测试连接",
};
type Metrics = Record<string, unknown> & {
  hit_at_1?: number; hit_at_5?: number; mrr?: number; errors?: number; cases?: number;
  hit_at_5_by_language?: Record<string, number>; pass_rate?: number; refusal_accuracy?: number; claim_support_rate?: number;
  key_point_coverage?: number; quote_verified_rate?: number; cites_expected_page_rate?: number; over_refusal_rate?: number;
  latency_p50_ms?: number; latency_p95_ms?: number; cost_per_question?: number; failures?: Record<string, number>;
};
type Config = { strategy: string; top_k: number; rewrite: boolean; prompt_version: string; generate: boolean; reference_query: boolean; model: string | null; embedding: string | null };
type Run = { id: number; label: string; status: "running" | "completed" | "failed"; error: string | null; metrics: Metrics | null; config: Config; created_at: string; done: number };
type Result = {
  id: number; case_id: string; question: string; answerable: boolean; rank: number | null; status?: string; answer?: string; error?: string; query?: string;
  failure?: string | null; human_verdict: "pass" | "fail" | null; retrieved?: { document_name: string; page: number | null }[];
  expected: { document: string; page: number }[]; claims?: { claim: string; supported: boolean }[]; key_points?: { point: string; covered: boolean }[];
};

const seconds = (value: number | null | undefined, t: Translate) => value === null || value === undefined ? "—" : t("{value} 秒", { value: (value / 1000).toFixed(1) });
const money = (value: number | null | undefined, t: Translate) => value === null || value === undefined ? t("未知") : t("{value} 元", { value: value.toFixed(4) });

function RunDetail({ run, onClose }: { run: Run; onClose: () => void }) {
  const t = useT();
  const { data, error, reload } = useGet<{ results: Result[] }>(`/admin/evals/${run.id}`);
  const [onlyFailed, setOnlyFailed] = useState(true);
  const [sent, setSent] = useState<number[]>([]);
  const action = useAction();
  const failed = (item: Result) => Boolean(item.failure || (item.status === undefined && item.answerable && (item.rank === null || item.rank > 5)));
  const shown = data?.results.filter((item) => !onlyFailed || failed(item)) ?? [];
  const reviewed = data?.results.filter((item) => item.human_verdict).length ?? 0;
  return (
    <section className="panel">
      <div className="panel-head"><div><h2>{run.label}</h2><p className="muted">{[run.config.model, run.config.embedding].filter(Boolean).join(" · ")}{run.config.generate && ` · ${t("已人工复核 {n} 道", { n: reviewed })}`}</p></div><button className="text-button" type="button" onClick={onClose}>{t("收起")}</button></div>
      {run.metrics?.failures && Object.keys(run.metrics.failures).length > 0 && <p>{t("失败原因：")}{Object.entries(run.metrics.failures).map(([name, count]) => `${t(FAILURES[name])} ${count}`).join(t("，"))}</p>}
      <label className="inline-field"><input type="checkbox" checked={onlyFailed} onChange={(event) => setOnlyFailed(event.target.checked)} /> {t("只看没通过的")}</label>
      <ErrorNote>{error || action.error}</ErrorNote>
      {!data && !error && <Loading />}
      {data && shown.length === 0 && <Empty title={t("没有未通过的题目")} />}
      {shown.map((item) => (
        <details className="case" key={item.id}>
          <summary><span className={`tag ${failed(item) ? "tag-warn" : "tag-good"}`}>{item.failure ? t(FAILURES[item.failure]) : failed(item) ? t("前 5 段没有命中") : t("通过")}</span> {item.question}</summary>
          {item.error && <p>{item.error}</p>}
          {item.query && item.query !== item.question && <p className="muted">{t("实际检索：{query}", { query: item.query })}</p>}
          <p className="muted">{t("应该找到：")}{item.answerable ? item.expected.map((e) => `${e.document} ${pageLabel(e.document, e.page, t)}`).join(t("；")) : t("资料里没有答案，应当说明无法回答")}</p>
          {item.retrieved && <p className="muted">{t("实际找到：")}{item.retrieved.map((e) => `${e.document_name} ${pageLabel(e.document_name, e.page, t)}`).join(t("；")) || t("无")}</p>}
          {item.answer && <RichText text={item.answer} />}
          {item.claims?.some((claim) => !claim.supported) && <><strong>{t("没有依据的说法")}</strong><ul>{item.claims.filter((claim) => !claim.supported).map((claim, index) => <li key={index}>{claim.claim}</li>)}</ul></>}
          {item.key_points?.some((point) => !point.covered) && <><strong>{t("漏掉的要点")}</strong><ul>{item.key_points.filter((point) => !point.covered).map((point, index) => <li key={index}>{point.point}</li>)}</ul></>}
          <div className="row">
            {item.status !== undefined && (["pass", "fail"] as const).map((verdict) => <button className="chip" type="button" key={verdict} aria-pressed={item.human_verdict === verdict} onClick={() => void action.run("verdict", async () => { await send("POST", `/admin/eval-results/${item.id}/verdict`, { verdict: item.human_verdict === verdict ? null : verdict }); reload(); })}>{verdict === "pass" ? t("人工判定通过") : t("人工判定不通过")}</button>)}
            <button className="chip" type="button" disabled={sent.includes(item.id)} onClick={() => void action.run("promote", async () => { await send("POST", `/admin/eval-results/${item.id}/bad-case`); setSent([...sent, item.id]); })}>{sent.includes(item.id) ? t("已加入问题案例") : t("加入问题案例")}</button>
          </div>
        </details>
      ))}
    </section>
  );
}

function Evals() {
  const t = useT();
  const dataset = useGet<{ name: string; note: string; cases: number; answerable: number; courses: { id: number; name: string }[] }>("/admin/dataset");
  const runs = useGet<Run[]>("/admin/evals");
  const { model } = useModel();
  const prompts = useGet<{ feature: string; version: string; active: boolean }[]>("/admin/prompts");
  const [strategy, setStrategy] = useState("hybrid");
  const [prompt, setPrompt] = useState("v2");
  const [rewrite, setRewrite] = useState(true);
  const [mode, setMode] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const action = useAction();
  const running = runs.data?.some((run) => run.status === "running") ?? false;
  const { reload } = runs;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(reload, 2000);
    return () => clearInterval(timer);
  }, [running, reload]);

  const course = dataset.data?.courses[0];
  const chosenMode = mode || (model ? "full" : "retrieval");
  const full = chosenMode === "full";
  const selected = runs.data?.find((run) => run.id === open);
  return (
    <>
      <section className="panel">
        <h2>{t("开始一次评测")}</h2>
        {dataset.data && <p className="muted">{t("{name}：{cases} 道题，其中 {unanswerable} 道在资料里没有答案，用来检查系统会不会硬答。{note}", { name: dataset.data.name, cases: dataset.data.cases, unanswerable: dataset.data.cases - dataset.data.answerable, note: dataset.data.note })}</p>}
        {dataset.data && !course && <div className="row"><p>{t("评测需要先加载示例课程。")}</p><button className="button secondary" type="button" disabled={Boolean(action.busy)} onClick={() => void action.run("demo", async () => { await send("POST", "/demo-course"); dataset.reload(); })}>{t("加载示例课程")}</button></div>}
        {course && (
          <div className="form-row">
            <label className="field narrow" htmlFor="eval-mode">{t("评测内容")}<select id="eval-mode" value={chosenMode} onChange={(event) => setMode(event.target.value)}><option value="full" disabled={!model}>{t("检索和回答")}</option><option value="retrieval">{t("只测检索")}</option><option value="reference">{t("只测检索（人工英译）")}</option></select></label>
            <label className="field narrow" htmlFor="eval-strategy">{t("检索方式")}<select id="eval-strategy" value={strategy} onChange={(event) => setStrategy(event.target.value)}><option value="hybrid">{t("混合")}</option><option value="vector">{t("仅语义")}</option><option value="keyword">{t("仅关键词")}</option></select></label>
            {full && <><label className="field narrow" htmlFor="eval-prompt">{t("回答提示词")}<select id="eval-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)}>{prompts.data?.filter((item) => item.feature === "answer").map((item) => <option key={item.version} value={item.version}>{item.version}{item.active && t("（使用中）")}</option>)}</select></label>
              <label className="inline-field"><input type="checkbox" checked={rewrite} onChange={(event) => setRewrite(event.target.checked)} /> {t("先改写成英文再检索")}</label></>}
            <button className="button primary" type="button" disabled={running || Boolean(action.busy)} onClick={() => void action.run("start", async () => { await send("POST", "/admin/evals", { course_id: course.id, config: { strategy, prompt_version: prompt, rewrite, generate: full, reference_query: chosenMode === "reference" } }); reload(); })}>{running ? t("评测进行中…") : t("开始评测")}</button>
          </div>
        )}
        <ModelNotice>{t("还没有连接大模型，现在只能免费测检索。要测回答质量、幻觉和成本，需要连接你自己的大模型。")}</ModelNotice>
        {full && <p className="muted">{t("这次评测会用 {model} 最多调用 {cases} 次，费用由你的模型账户承担。", { model, cases: (dataset.data?.cases ?? 0) * 3 })}</p>}
        <ErrorNote>{action.error || dataset.error || runs.error}</ErrorNote>
      </section>
      <section className="panel">
        <h2>{t("方案对比")}</h2>
        {!runs.data && !runs.error && <Loading />}
        {runs.data?.length === 0 && <Empty title={t("还没有评测记录")}>{t("换不同方案各跑一次，就能在这里比较。")}</Empty>}
        {runs.data && runs.data.length > 0 && <div className="table-wrap"><table className="data-table numbers">
          <thead><tr><th>{t("方案")}</th><th>{t("首段命中")}</th><th>{t("前 5 命中")}</th><th>{t("中文 / 英文")}</th><th>{t("整体通过")}</th><th>{t("有依据的说法")}</th><th>{t("要点覆盖")}</th><th>{t("该拒则拒")}</th><th>{t("耗时中位数")}</th><th>{t("单题成本")}</th></tr></thead>
          <tbody>{runs.data.map((run) => { const m = run.metrics; return (
            <tr key={run.id}><td><button className="text-button" type="button" disabled={run.done === 0} onClick={() => setOpen(run.id === open ? null : run.id)}>#{run.id} {run.label}</button>
              {run.status === "running" && <small>{t("进行中 {done} / {cases}", { done: run.done, cases: dataset.data?.cases })}</small>}{run.status === "failed" && <small className="late">{run.error}</small>}{Boolean(m?.errors) && <small className="late">{t("{n} 道出错", { n: m?.errors })}</small>}</td>
              <td>{percent(m?.hit_at_1)}</td><td>{percent(m?.hit_at_5)}</td><td>{percent(m?.hit_at_5_by_language?.zh)} / {percent(m?.hit_at_5_by_language?.en)}</td>
              <td>{percent(m?.pass_rate)}</td><td>{percent(m?.claim_support_rate)}</td><td>{percent(m?.key_point_coverage)}</td><td>{percent(m?.refusal_accuracy)}</td>
              <td>{seconds(m?.latency_p50_ms, t)}</td><td>{m?.latency_p50_ms === undefined ? "—" : money(m.cost_per_question, t)}</td></tr>); })}</tbody>
        </table></div>}
        <p className="muted">{t("“首段命中”和“前 5 命中”指正确页面排在第 1 段或前 5 段的比例。“有依据的说法”和“要点覆盖”由大模型打分，请抽查并人工复核。")}</p>
      </section>
      {selected && <RunDetail key={selected.id} run={selected} onClose={() => setOpen(null)} />}
    </>
  );
}

type BadCase = { id: number; source: string; question: string; detail: string; category: string; status: string; note: string | null };
const CASE_STATUS = { open: "待处理", planned: "已排期", fixed: "已修复", wont_fix: "不处理" };

function Cases() {
  const t = useT();
  const { data, error, reload } = useGet<BadCase[]>("/admin/bad-cases");
  const [notes, setNotes] = useState<Record<number, string>>({});
  const action = useAction();
  const update = (id: number, body: object) => void action.run("save", async () => { await send("PATCH", `/admin/bad-cases/${id}`, body); reload(); });
  return (
    <section className="panel">
      <h2>{t("问题案例")}</h2><p className="muted">{t("来自用户点“有问题”的回答，和评测里没通过的题。先归类原因，再决定怎么改。")}</p>
      <ErrorNote>{error || action.error}</ErrorNote>
      {!data && !error && <Loading />}
      {data?.length === 0 && <Empty title={t("还没有问题案例")} />}
      {data?.map((item) => (
        <article className="case" key={item.id}>
          <h3>{item.question}</h3>
          <div className="row"><span className="tag">{item.source === "eval" ? t("评测") : t("用户反馈")}</span>
            <label className="inline-field">{t("原因")} <select value={item.category} onChange={(event) => update(item.id, { category: event.target.value })}>{Object.entries(FAILURES).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
            <label className="inline-field">{t("进度")} <select value={item.status} onChange={(event) => update(item.id, { status: event.target.value })}>{Object.entries(CASE_STATUS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label></div>
          <details><summary>{t("查看详情")}</summary><pre className="detail-text">{item.detail}</pre></details>
          <label className="field" htmlFor={`note-${item.id}`}>{t("分析和改法")}<textarea id={`note-${item.id}`} rows={2} maxLength={4000} value={notes[item.id] ?? item.note ?? ""} onChange={(event) => setNotes({ ...notes, [item.id]: event.target.value })} /></label>
          {notes[item.id] !== undefined && notes[item.id] !== (item.note ?? "") && <button className="button secondary" type="button" onClick={() => update(item.id, { note: notes[item.id] })}>{t("保存")}</button>}
        </article>
      ))}
    </section>
  );
}

type Overview = {
  answers: number; answer_statuses: Record<string, number>; helpful: number; unhelpful: number; latency_p50_ms: number | null; latency_p95_ms: number | null; open_bad_cases: number;
  funnel: { step: string; courses: number }[];
  calls: { feature: string; calls: number; failed: number; input_tokens: number; output_tokens: number; cost: number | null; avg_latency_ms: number }[];
};

function Usage() {
  const t = useT();
  const { data, error } = useGet<Overview>("/admin/overview");
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Loading />;
  const rated = data.helpful + data.unhelpful;
  const most = Math.max(1, ...data.funnel.map((item) => item.courses));
  const stats = [[t("回答次数"), data.answers], [t("评价为有用"), rated ? `${data.helpful} / ${rated}` : t("暂无评价")], [t("依据不足而未完整回答"), data.answer_statuses.insufficient ?? 0], [t("引文未核实"), data.answer_statuses.unverified ?? 0], [t("回答耗时（中位数 / 95 分位）"), `${seconds(data.latency_p50_ms, t)} / ${seconds(data.latency_p95_ms, t)}`], [t("待处理案例"), data.open_bad_cases]];
  return (
    <>
      <section className="panel"><h2>{t("问答表现")}</h2><dl className="stats">{stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
      <section className="panel"><h2>{t("学习流程走到哪一步")}</h2><p className="muted">{t("每一步有多少门课做过。单人使用时只能看流程有没有断，不能代表用户行为。")}</p>
        <ul className="funnel">{data.funnel.map((item) => <li key={item.step}><span>{item.step}</span><progress value={item.courses} max={most} aria-label={item.step} /><span>{item.courses}</span></li>)}</ul></section>
      <section className="panel"><h2>{t("模型调用和成本")}</h2>
        {data.calls.length === 0 ? <Empty title={t("还没有调用过大模型")} /> : <div className="table-wrap"><table className="data-table numbers"><thead><tr><th>{t("功能")}</th><th>{t("次数")}</th><th>{t("失败")}</th><th>{t("输入 token")}</th><th>{t("输出 token")}</th><th>{t("平均耗时")}</th><th>{t("总成本")}</th></tr></thead><tbody>{data.calls.map((item) => <tr key={item.feature}><td>{t(FEATURES[item.feature] ?? item.feature)}</td><td>{item.calls}</td><td>{item.failed}</td><td>{item.input_tokens.toLocaleString()}</td><td>{item.output_tokens.toLocaleString()}</td><td>{seconds(item.avg_latency_ms, t)}</td><td>{money(item.cost, t)}</td></tr>)}</tbody></table></div>}
        <p className="muted">{t("成本按官网原价估算，单位为元，美元按 1 比 7 折算。实际费用以服务商账单为准。")}</p></section>
    </>
  );
}

function Prompts() {
  const t = useT();
  const { data, error } = useGet<{ feature: string; version: string; active: boolean; text: string }[]>("/admin/prompts");
  return (
    <section className="panel"><h2>{t("提示词版本")}</h2><p className="muted">{t("每个版本是一个文件。改动时新建版本，先评测再启用，不直接改正在使用的版本。")}</p><ErrorNote>{error}</ErrorNote>
      {!data && !error && <Loading />}
      {data?.map((item) => <details className="case" key={item.feature + item.version}><summary>{t(FEATURES[item.feature] ?? "评测打分")} {item.version} {item.active && <span className="tag tag-good">{t("使用中")}</span>}</summary><pre className="detail-text">{item.text}</pre></details>)}
    </section>
  );
}

export default function Console({ tab }: { tab: string }) {
  const t = useT();
  const { user } = useAccount();
  if (!user?.is_admin) {
    return <Shell active="admin"><main className="page-content detail-content"><section className="panel"><Empty title={t("这里只有网站的管理者可以打开")}>{t("你的课程和学习功能不受影响。")}</Empty></section></main></Shell>;
  }
  return (
    <Shell active="admin">
      <main className="page-content detail-content">
        <h1 className="admin-title">{t("评测后台")}</h1>
        <nav className="tabs" aria-label={t("后台功能")}>{Object.entries(TABS).map(([key, label]) => <Link key={key} href={`/admin?tab=${key}`} aria-current={key === tab ? "page" : undefined}>{t(label)}</Link>)}</nav>
        {tab === "cases" ? <Cases /> : tab === "usage" ? <Usage /> : tab === "prompts" ? <Prompts /> : <Evals />}
      </main>
    </Shell>
  );
}
