export const TABS = {
  materials: "资料", ask: "问答", assignments: "作业", review: "复习", practice: "练习", plan: "计划",
} as const;

export type Tab = keyof typeof TABS;

export function isTab(value?: string): value is Tab {
  return value !== undefined && Object.hasOwn(TABS, value);
}
