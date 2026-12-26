import type { SceneShader } from "./shaders";

/** The backgrounds a student can switch between. The first one is the default. */
export const SCENES = {
  spine: { name: "星尘书塔", line: "一本一本，\n叠成你的高度。", sub: "每门课都在这里，转一转，挑一本。", shader: "spine" },
  sunset: { name: "落日飞行", line: "太阳下山，\n心也慢下来。", sub: "开始专注，海面就只剩你和光。", shader: "mirror" },
  forest: { name: "萤火森林", line: "走慢一点，\n有光带路。", sub: "不用看清整片林子，先走下一步。", shader: "forest" },
  cabin: { name: "雪夜小屋", line: "雪落下来，\n灯还亮着。", sub: "给自己留一盏灯，一段不被打扰的时间。", shader: "cabin" },
  city: { name: "江畔夜城", line: "城市还醒着，\n你不是一个人。", sub: "每一盏灯下，都有人在努力。", shader: "city" },
} as const satisfies Record<string, { name: string; line: string; sub: string; shader: SceneShader }>;

/** What the album cover turns into while music plays. */
export const EFFECTS = { flow: "流光", mirror: "水面倒影", dust: "粒子画" } as const satisfies Partial<Record<SceneShader, string>>;

export const LAYOUTS = { ring: "环绕式", hero: "首屏式" } as const;

export type SceneId = keyof typeof SCENES;
export type EffectId = keyof typeof EFFECTS;
export type LayoutId = keyof typeof LAYOUTS;

export const thumbnail = (id: SceneId | EffectId) => `/scenes/${id}.jpg`;
