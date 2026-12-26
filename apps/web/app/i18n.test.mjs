import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const app = fileURLToPath(new URL(".", import.meta.url));
const bridge = join(app, "../../../tools/music-bridge/server.mjs");
const CHINESE = /[\p{Script=Han}，。、；：（）]/u;
const COMPILER = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext };
const load = (code) => import("data:text/javascript;base64," + Buffer.from(ts.transpileModule(code, { compilerOptions: COMPILER }).outputText).toString("base64"));

const english = readFileSync(join(app, "en.ts"), "utf8");
const { EN } = await load(english);
const { TRANSLATORS, toLanguage } = await load(readFileSync(join(app, "translate.ts"), "utf8").replace(/^import .*en";$/m, english.replace("export ", "")));

/** Every Chinese text in one file, and those written in a way that can never be translated. */
function chineseText(file) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const texts = [];
  const untranslatable = [];
  const visit = (node) => {
    if (ts.isRegularExpressionLiteral(node)) return;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (CHINESE.test(node.text)) (ts.isJsxAttribute(node.parent) ? untranslatable : texts).push(node.text);
    } else if ((ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) && CHINESE.test(node.text)) {
      untranslatable.push(node.text.trim());
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { texts, untranslatable };
}

const files = readdirSync(app, { recursive: true }).filter((name) => /\.tsx?$/.test(name) && !name.endsWith("en.ts")).map((name) => [name, chineseText(join(app, name))]);
// The page also shows the music service's errors. Its start-up message only appears in a terminal.
files.push(["tools/music-bridge/server.mjs", { ...chineseText(bridge), untranslatable: [] }]);
// The switch shows each language in its own words.
const OWN_WORDS = new Set(["切换到中文"]);

test("every Chinese text in the interface has an English translation", () => {
  const missing = files.flatMap(([name, { texts }]) => texts.filter((text) => !Object.hasOwn(EN, text) && !OWN_WORDS.has(text)).map((text) => `${name}: ${text}`));
  assert.deepEqual(missing, []);
});

test("no Chinese is written directly in the page or glued together from pieces", () => {
  assert.deepEqual(files.flatMap(([name, { untranslatable }]) => untranslatable.map((text) => `${name}: ${text}`)), []);
});

test("translations use the same values as the Chinese text and none is left over", () => {
  const used = new Set(files.flatMap(([, { texts }]) => texts));
  assert.deepEqual(Object.keys(EN).filter((text) => !used.has(text)), []);
  const names = (text) => [...new Set([...text.matchAll(/\{(\w+)/g)].map((match) => match[1]))].sort();
  const same = (text) => names(EN[text]).join() === names(text).join() || text === "约 {fen} 分钱"; // English shows yuan, not fen.
  assert.deepEqual(Object.keys(EN).filter((text) => !same(text)), []);
});

test("values, singular and plural are filled in", () => {
  assert.equal(TRANSLATORS.zh("还有 {n} 天", { n: 1 }), "还有 1 天");
  assert.equal(TRANSLATORS.en("还有 {n} 天", { n: 1 }), "1 day left");
  assert.equal(TRANSLATORS.en("还有 {n} 天", { n: 3 }), "3 days left");
  assert.equal(TRANSLATORS.en("Lecture 1"), "Lecture 1");
});

test("any kind of Chinese gets the Chinese interface and everything else gets English", () => {
  assert.deepEqual(["zh", "zh-CN,zh;q=0.9", "zh-Hant-HK", "en-GB", "fr", null].map(toLanguage), ["zh", "zh", "zh", "en", "en", "en"]);
});
