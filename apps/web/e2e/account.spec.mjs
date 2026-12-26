import { test, expect } from "@playwright/test";

const OWNER_COURSE = "UI fixture - Retrieval interaction test";
test.use({ storageState: { cookies: [], origins: [] } });

async function register(page, email, password = "a long password") {
  await expect(page.getByRole("heading", { name: "注册账号" })).toBeVisible(); // Not still the login form.
  await page.getByLabel("邮箱", { exact: true }).fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByLabel("再输入一次密码").fill(password);
  await page.getByRole("button", { name: "注册并登录" }).click();
}

test("a visitor registers, sees only their own courses, signs out and signs in again", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("link", { name: "注册一个" }).click();
  await register(page, "student@example.com");
  await expect(page.getByRole("heading", { name: "今天", exact: true })).toBeVisible();
  await expect(page.getByText(OWNER_COURSE)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "评测后台" })).toHaveCount(0);

  await page.getByRole("button", { name: "新建课程" }).last().click();
  await page.getByLabel("课程名称").fill("My own course");
  await page.getByRole("button", { name: "创建", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My own course" })).toBeVisible();

  await page.goto("/courses/1");
  await expect(page.getByText(OWNER_COURSE)).toHaveCount(0);
  await expect(page.getByText("Course not found").or(page.getByText("不存在")).first()).toBeVisible();

  await page.goto("/");
  await page.getByText("账号", { exact: true }).click();
  await expect(page.getByText("student@example.com")).toBeVisible();
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("邮箱", { exact: true }).fill("student@example.com");
  await page.getByLabel("密码", { exact: true }).fill("not the password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.locator(".upload-error")).toHaveText("邮箱或密码不正确");
  await page.getByLabel("密码", { exact: true }).fill("a long password");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByRole("link", { name: "打开 My own course" })).toBeVisible();
});

test("signing in returns to the page that was asked for, but never to another website", async ({ page }, info) => {
  await page.goto("/models");
  await expect(page).toHaveURL(/\/login\?next=%2Fmodels$/);
  await page.getByRole("link", { name: "注册一个" }).click();
  await register(page, `returning${info.repeatEachIndex}@example.com`);
  await expect(page).toHaveURL(/\/models$/);
  await page.goto("/login?next=//evil.example");
  await expect(page).toHaveURL("http://localhost:3000/");
});

test("different passwords are refused before anything is sent", async ({ page }) => {
  const sent = [];
  page.on("request", (request) => { if (request.url().endsWith("/auth/register")) sent.push(request); });
  await page.goto("/register");
  await page.getByLabel("邮箱", { exact: true }).fill("typo@example.com");
  await page.getByLabel("密码", { exact: true }).fill("a long password");
  await page.getByLabel("再输入一次密码").fill("a lonh password");
  await page.getByRole("button", { name: "注册并登录" }).click();
  await expect(page.locator(".upload-error")).toHaveText("两次输入的密码不一样。");
  expect(sent).toHaveLength(0);
});

test("signing out in one tab closes the other tab", async ({ page, context }) => {
  await page.goto("/register");
  await register(page, "tabs@example.com");
  await expect(page.getByRole("heading", { name: "今天", exact: true })).toBeVisible();
  const other = await context.newPage();
  await other.goto("/models");
  await expect(other.getByRole("button", { name: "布景" })).toBeVisible();
  await page.getByText("账号", { exact: true }).click();
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(other).toHaveURL(/\/login/);
});

test("the page also works from 127.0.0.1", async ({ page }) => {
  await page.goto("http://127.0.0.1:3000/register");
  await register(page, "loopback@example.com");
  await expect(page.getByRole("heading", { name: "今天", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "今天", exact: true })).toBeVisible();
});
