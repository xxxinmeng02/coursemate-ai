import { test, expect } from "@playwright/test";

const CHINESE = /\p{Script=Han}/u;

/** Everything a student can read or hear on the page, except the button that offers Chinese. */
async function chineseOnPage(page) {
  const texts = await page.evaluate(() => [document.title, ...[...document.querySelectorAll("body *")].filter((element) => !element.closest("script, style, [lang='zh-CN']")).flatMap((element) => [
    ...[...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.data),
    ...["aria-label", "placeholder", "title", "alt"].map((name) => element.getAttribute(name) ?? ""),
  ])]);
  return texts.filter((text) => CHINESE.test(text));
}

test("switching to English changes the open page, the title and the API's messages, and lasts after a reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "我的课程" })).toHaveCount(0); // The circle holds the courses.
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(page.getByRole("link", { name: "Workspace", exact: true })).toBeVisible();
  // The music carries on, because the page is not loaded again.
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();

  await page.goto("/admin?tab=usage");
  await expect(page).toHaveTitle("Evaluation · CourseMate AI");
  await expect(page.getByText("Uploaded files")).toBeVisible(); // This text comes from the API.
  expect(await page.locator("html").getAttribute("lang")).toBe("en");

  await page.getByRole("button", { name: "切换到中文" }).click();
  await expect(page.getByText("上传资料")).toBeVisible();
  await expect(page).toHaveTitle("评测后台 · CourseMate AI");
});

test.describe("a browser set to English", () => {
  test.use({ locale: "en-GB" });

  test("starts in English on every page, with nothing left in Chinese", async ({ page }) => {
    for (const tab of ["materials", "ask", "assignments", "review", "practice", "plan"]) {
      await page.goto(`/courses/1?tab=${tab}`);
      await expect(page.locator(".panel").first()).toBeVisible();
      expect(await chineseOnPage(page), tab).toEqual([]);
    }
    for (const path of ["/", "/focus", "/models", "/models/openai", "/models/claude", "/models/gemini", "/models/deepseek",
      "/admin", "/admin?tab=cases", "/admin?tab=usage", "/admin?tab=prompts"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      if (path.endsWith("prompts")) await page.locator(".detail-text").evaluateAll((all) => all.forEach((item) => item.remove())); // Prompts are shown as written.
      expect(await chineseOnPage(page), path).toEqual([]);
    }
    await page.goto("/");
    await page.getByRole("button", { name: "Scenes", exact: true }).click();
    expect(await chineseOnPage(page), "scenes").toEqual([]);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Playlist", exact: true }).click();
    expect(await chineseOnPage(page), "playlist").toEqual([]);
  });

  test("the answer language starts as the interface language", async ({ page }) => {
    await page.goto("/courses/1?tab=ask");
    await expect(page.getByRole("combobox", { name: /^Language/ })).toHaveValue("en");
  });

  test("plans and tasks made by the API are in English", async ({ page }) => {
    await page.goto("/courses/1?tab=plan");
    await page.getByRole("button", { name: "Create plan" }).click();
    await expect(page.getByText("Review: MIT6_006S20_lec10.pdf")).toBeVisible();
    expect(await chineseOnPage(page)).toEqual([]);
  });
});
