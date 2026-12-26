"use client";

import { useRouter } from "next/navigation";
import { ChangeEvent, useRef, useState } from "react";
import { pageLabel, send, useAction, useGet, type Course, type CourseDocument, type DocumentKind } from "../api";
import { deleteCourse, processDocument, request } from "../course-api";
import { useT } from "../i18n";
import { FileIcon, RefreshIcon, TrashIcon, UploadIcon } from "../icons";
import RetrievalDebug from "../retrieval-debug";
import { Dialog, Empty, ErrorNote, Loading } from "../ui";

const KINDS: Record<DocumentKind, string> = { lecture: "课件", assignment: "作业要求", exam: "考试说明", notes: "笔记" };
const STATES = { processing: "处理中", indexed: "可以使用", not_indexed: "未建索引", failed: "处理失败" };

function guessKind(name: string): DocumentKind {
  if (/assignment|rubric|作业|评分/i.test(name)) return "assignment";
  if (/exam|考试|试卷/i.test(name)) return "exam";
  return /note|笔记/i.test(name) ? "notes" : "lecture";
}

function Preview({ course, document, onClose }: { course: Course; document: CourseDocument; onClose: () => void }) {
  const t = useT();
  const { data, error } = useGet<{ pages: string[] }>(`/courses/${course.id}/documents/${document.id}/pages`);
  return (
    <Dialog title={document.name} onClose={onClose}>
      <p className="muted">{t("这是系统读到的文字，AI 只能看到这些内容。图片和扫描件里的字不会出现在这里。")}</p>
      <ErrorNote>{error}</ErrorNote>
      {!data && !error && <Loading />}
      {data?.pages.map((page, index) => (
        <section className="page-text" key={index}><h3>{pageLabel(document.name, index + 1, t)}</h3><pre>{page || t("（没有文字）")}</pre></section>
      ))}
    </Dialog>
  );
}

export default function Materials({ course, reload }: { course: Course; reload: () => void }) {
  const t = useT();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const action = useAction();
  const [preview, setPreview] = useState<CourseDocument | null>(null);
  const [removing, setRemoving] = useState<CourseDocument | "course" | null>(null);

  function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (!files.length) return;
    void action.run("upload", async () => {
      try {
        for (const file of files) {
          const form = new FormData();
          form.append("file", file);
          form.append("kind", guessKind(file.name));
          await request(`/courses/${course.id}/documents`, { method: "POST", body: form });
        }
      } finally {
        reload();
      }
    });
  }

  function confirmRemoval() {
    void action.run("remove", async () => {
      if (removing === "course") {
        await deleteCourse(course.id);
        router.push("/");
      } else if (removing) {
        await send("DELETE", `/courses/${course.id}/documents/${removing.id}`);
        setRemoving(null);
        reload();
      }
    });
  }

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <div><h2>{t("课程资料")}</h2><p className="muted">{t("支持 PDF、PPTX、TXT、MD、SRT 和 VTT，每个文件不超过 10 MB。")}</p></div>
          <input ref={input} className="sr-only" type="file" multiple accept=".pdf,.pptx,.txt,.md,.srt,.vtt" aria-label={t("选择要上传的资料")} onChange={upload} />
          <button className="button primary" type="button" disabled={Boolean(action.busy)} onClick={() => input.current?.click()}>
            <UploadIcon width={18} height={18} /> {action.busy === "upload" ? t("正在上传…") : t("上传资料")}</button>
        </div>
        {!removing && <ErrorNote>{action.error}</ErrorNote>}
        {course.documents.length === 0 ? <Empty title={t("还没有资料")}>{t("上传课件、作业要求或考试说明后，就可以提问、拆作业和出练习题。")}</Empty> : (
          <ul className="document-list">
            {course.documents.map((item) => (
              <li key={item.id}>
                <span className="file-tile"><FileIcon width={18} height={18} /></span>
                <strong>{item.name}</strong>
                <select aria-label={t("{name} 的类型", { name: item.name })} value={item.kind} disabled={Boolean(action.busy)}
                  onChange={(event) => void action.run("kind", async () => { await send("PATCH", `/courses/${course.id}/documents/${item.id}`, { kind: event.target.value }); reload(); })}>
                  {Object.entries(KINDS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                </select>
                <span className={`status-chip status-${item.processing_state}`}>{item.processing_state === "processing" && <span className="spinner" />}{t(STATES[item.processing_state])}</span>
                <span className="row-actions">
                  {(item.processing_state === "failed" || item.processing_state === "not_indexed") && (
                    <button className="text-button" type="button" disabled={Boolean(action.busy)} onClick={() => void action.run("retry", async () => { await processDocument(course.id, item.id); reload(); })}><RefreshIcon width={14} height={14} /> {t("重试")}</button>)}
                  <button className="text-button" type="button" disabled={item.status !== "ready"} onClick={() => setPreview(item)}>{t("查看原文")}</button>
                  <button className="icon-button" type="button" aria-label={t("删除 {name}", { name: item.name })} onClick={() => { action.setError(""); setRemoving(item); }}><TrashIcon width={16} height={16} /></button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <RetrievalDebug key={course.id} courseId={course.id} />
      <button className="text-button danger-text" type="button" onClick={() => { action.setError(""); setRemoving("course"); }}>{t("删除这门课")}</button>
      {preview && <Preview course={course} document={preview} onClose={() => setPreview(null)} />}
      {removing && (
        <Dialog title={removing === "course" ? t("删除“{name}”？", { name: course.name }) : t("删除“{name}”？", { name: removing.name })} onClose={() => setRemoving(null)}>
          <p>{removing === "course" ? t("资料、对话、笔记、练习和计划都会一起删除，无法恢复。") : t("原文件和从中读到的文字会一起删除，无法恢复。已经生成的笔记和练习会保留。")}</p>
          <ErrorNote>{action.error}</ErrorNote>
          <button className="button danger" type="button" disabled={Boolean(action.busy)} onClick={confirmRemoval}>{action.busy ? t("正在删除…") : t("确认删除")}</button>
        </Dialog>
      )}
    </>
  );
}
