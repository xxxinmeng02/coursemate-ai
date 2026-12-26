import { notFound } from "next/navigation";
import { isTab } from "@/app/course/tabs";
import Workspace from "@/app/course/workspace";

export default async function CoursePage({ params, searchParams }: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{ tab?: string; conversation?: string }>;
}) {
  const [{ courseId }, { tab, conversation }] = await Promise.all([params, searchParams]);
  if (!/^\d+$/.test(courseId) || Number(courseId) < 1) notFound();
  return (
    <Workspace key={courseId} courseId={Number(courseId)} tab={isTab(tab) ? tab : "materials"}
      conversation={conversation && /^\d+$/.test(conversation) ? Number(conversation) : null} />
  );
}
