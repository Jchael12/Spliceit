import { test, expect } from "@playwright/test";
import { preview } from "vite";

test("a legal page cannot replace the installed app shell offline", async ({page,context}) => {
  const server = await preview({preview:{host:"127.0.0.1",port:5190}});
  try {
    const base = server.resolvedUrls.local[0];
    await page.goto(base+"app.html");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.goto(base+"privacy.html");
    await context.setOffline(true);
    await page.goto(base+"login");
    await expect(page.locator("#root")).not.toBeEmpty();
    await expect(page.locator('input[type="email"]').first()).toBeVisible();
    expect(await page.evaluate(async () => !!await caches.match("/api/auth/me"))).toBe(false);
    await page.setViewportSize({width:375,height:812});
    await page.goto(base+"credits#fonts");
    const fonts = page.locator("#fonts article");
    await expect(fonts).toHaveCount(4);
    await fonts.first().locator("summary").click();
    await expect(fonts.first().locator("pre")).toContainText("Lark Sigmuond Babao");
    await expect(page.locator("#licenses summary").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  } finally {
    await context.setOffline(false);
    await server.close();
  }
});

test("home shows the overview once and allows an explicit revisit", async ({page}) => {
  const server = await preview({preview:{host:"127.0.0.1",port:5190}});
  try {
    const base = server.resolvedUrls.local[0];
    await page.goto(base);
    const overview = page.getByRole("heading",{name:"Split bills, keep friends."});
    await expect(overview).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(base+"login");
    await expect(page.locator('input[type="email"]').first()).toBeVisible();
    await page.goto(base+"welcome");
    await expect(overview).toBeVisible();
  } finally {
    await server.close();
  }
});

test("a saved session goes from account loading to dashboard", async ({page}) => {
  const server = await preview({preview:{host:"127.0.0.1",port:5190}});
  const base = server.resolvedUrls.local[0];
  let resume;
  const checking = new Promise(resolve => { resume = resolve; });
  try {
    await page.addInitScript(() => {
      localStorage.setItem("splitink.auth.token","cookie");
      localStorage.setItem("splitink.help.seen","1");
    });
    const user = {id:"ana",name:"Ana",email:"ana@example.com"};
    await page.route("**/api/**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/auth/me") await checking;
      const json = {
        "/api/auth/me": {user},
        "/api/groups": {groups:[],users:[user],profile:user},
        "/api/payments/intents": {intents:[]},
      }[path] || {};
      await route.fulfill({json});
    });
    await page.goto(base);
    await expect(page).toHaveURL(base+"dashboard");
    await expect(page.getByText("Checking your account…").first()).toBeVisible();
    await expect(page.locator('input[type="email"]')).toHaveCount(0);
    resume();
    await expect(page.getByRole("heading",{name:"Hi, Ana!"})).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    resume();
    await server.close();
  }
});

test("expired sessions go to sign-in after renewal fails", async ({page}) => {
  const server = await preview({preview:{host:"127.0.0.1",port:5190}});
  try {
    const base = server.resolvedUrls.local[0];
    await page.addInitScript(() => localStorage.setItem("splitink.auth.token","cookie"));
    await page.route("**/api/**", route => route.fulfill({status:401,json:{error:"Session expired"}}));
    await page.goto(base);
    await expect(page).toHaveURL(base+"login");
    await expect(page.locator('input[type="email"]').first()).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("splitink.auth.token"))).toBeNull();
  } finally {
    await server.close();
  }
});
