"use client";

import Link from "next/link";
import { Fragment, ReactNode, useEffect, useRef } from "react";
import { AccountMenu, useAccount } from "./account";
import { pageLabel, useModel, type Citation, type CourseDocument } from "./api";
import { LanguageSwitch, useT } from "./i18n";
import { BookIcon, CloseIcon } from "./icons";
import { openDrawer, setBare } from "./immersive/store";
import type { Translate } from "./translate";

const NAV = [["home", "/", "学习工作台"], ["focus", "/focus", "专注"], ["models", "/models", "连接大模型"], ["admin", "/admin", "评测后台"]] as const;

export function Shell({ active, children }: { active: "home" | "focus" | "models" | "admin"; children: ReactNode }) {
  const t = useT();
  const { model, loading } = useModel();
  const { user } = useAccount();
  return (
    <div className="app-page">
      <header className="topbar">
        <Link className="brand" href="/" aria-label={t("CourseMate 首页")}>
          <span className="brand-mark"><BookIcon width={21} height={21} /></span><span>CourseMate AI</span>
        </Link>
        <nav className="topnav" aria-label={t("主导航")}>
          {NAV.filter(([key]) => key !== "admin" || user?.is_admin).map(([key, href, label]) => <Link className="topnav-link" key={key} href={href} aria-current={active === key ? "page" : undefined}>{t(label)}</Link>)}
        </nav>
        {!loading && <Link className="environment-pill" href="/models">{model ? <><span className="live-dot" />{model}</> : t("未连接大模型")}</Link>}
        <div className="topbar-actions">
          <LanguageSwitch />
          <button className="button secondary" type="button" onClick={() => openDrawer("scenes")}>{t("布景")}</button>
          <button className="button secondary scenery-only" type="button" onClick={() => setBare(true)}>{t("只看风景")}</button>
          <AccountMenu />
        </div>
      </header>
      {children}
    </div>
  );
}

export function ErrorNote({ children }: { children?: ReactNode }) {
  return children ? <p className="upload-message upload-error" role="alert">{children}</p> : null;
}

/** Shown where a feature needs a model and nobody has connected one. */
export function ModelNotice({ children }: { children: ReactNode }) {
  const t = useT();
  const { model, loading } = useModel();
  if (model || loading) return null;
  return <p className="notice model-notice"><span>{children}</span><Link className="text-button" href="/models">{t("去连接大模型")}</Link></p>;
}

export function Loading({ label }: { label?: string }) {
  const t = useT();
  return <p className="loading-note" role="status"><span className="spinner" /> {label ?? t("正在加载…")}</p>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-note"><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className="dialog" aria-label={title} onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className="dialog-body">
        <div className="dialog-head"><h2>{title}</h2>
          <button className="icon-button" type="button" aria-label={t("关闭")} onClick={() => ref.current?.close()}><CloseIcon /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Source({ citation }: { citation: Citation | null }) {
  const t = useT();
  if (!citation) return <span className="tag tag-warn">{t("没有来源")}</span>;
  return (
    <details className="source">
      <summary>{citation.document_name} · {pageLabel(citation.document_name, citation.page, t)}
        {!citation.verified && <span className="tag tag-warn">{t("引文未核实")}</span>}</summary>
      <blockquote>{citation.quote ?? citation.text}</blockquote>
    </details>
  );
}

function inline(text: string, t: Translate, onCite?: (id: number) => void) {
  return text.split(/(\*\*[^*]+\*\*|\[\d+\])/g).map((part, index) => {
    const marker = /^\[(\d+)\]$/.exec(part);
    if (marker) {
      return onCite
        ? <button key={index} type="button" className="cite" aria-label={t("查看来源 {n}", { n: marker[1] })} onClick={() => onCite(Number(marker[1]))}>{marker[1]}</button>
        : <sup key={index}>{part}</sup>;
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

/** Renders the small Markdown subset the prompts ask for, always as text and never as HTML. */
export function RichText({ text, onCite }: { text: string; onCite?: (id: number) => void }) {
  const t = useT();
  const blocks: { kind: "p" | "ul" | "ol" | "h"; lines: string[] }[] = [];
  let open = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) { open = false; continue; }
    const kind = /^[-*•]\s+/.test(line) ? "ul" : /^\d+[.)、]\s*/.test(line) ? "ol" : /^#{1,4}\s/.test(line) ? "h" : "p";
    const content = line.replace(/^([-*•]\s+|\d+[.)、]\s*|#{1,4}\s+)/, "");
    const last = blocks.at(-1);
    if (last && last.kind === kind && kind !== "h" && (open || kind !== "p")) last.lines.push(content);
    else blocks.push({ kind, lines: [content] });
    open = true;
  }
  return (
    <div className="rich-text">
      {blocks.map((block, index) => {
        if (block.kind === "h") return <h4 key={index}>{inline(block.lines[0], t, onCite)}</h4>;
        if (block.kind === "p") return <p key={index}>{block.lines.map((line, i) => <Fragment key={i}>{i > 0 && <br />}{inline(line, t, onCite)}</Fragment>)}</p>;
        const List = block.kind;
        return <List key={index}>{block.lines.map((line, i) => <li key={i}>{inline(line, t, onCite)}</li>)}</List>;
      })}
    </div>
  );
}

/** Pick one processed document; kinds listed first are offered first. */
export function DocumentSelect({ id, documents, prefer, value, onChange, label }: {
  id: string; documents: CourseDocument[]; prefer: string[]; value: number | null;
  onChange: (id: number) => void; label: string;
}) {
  return (
    <label className="field" htmlFor={id}>{label}
      <select id={id} value={value ?? ""} onChange={(event) => onChange(Number(event.target.value))}>
        {readyDocuments(documents, prefer).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
  );
}

export function readyDocuments(documents: CourseDocument[], prefer: string[]) {
  return documents.filter((item) => item.status === "ready")
    .sort((a, b) => Number(prefer.includes(b.kind)) - Number(prefer.includes(a.kind)) || a.id - b.id);
}
