import { test, expect } from "@playwright/test";
import { createServer } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let api, vite, base, dir;
test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "spliceit-"));
  process.env.SPLICEIT_DATA_DIR = dir;
  api = (await import("../server/index.js")).server;
  await new Promise(resolve => api.listen(0, "127.0.0.1", resolve));
  vite = await createServer({ server: { host: "127.0.0.1", port: 5188,
    proxy: { "/api": { target: "http://127.0.0.1:" + api.address().port } } } });
  await vite.listen();
  base = vite.resolvedUrls.local[0].slice(0,-1);
});
test.afterAll(async () => {
  api.closeAllConnections();
  api.close();
  await vite?.close();
  await rm(dir, {recursive:true});
});

test("two accounts join, add expenses concurrently and review wallet payments", async ({browser, request}) => {
  test.setTimeout(40000);
  async function account(name) {
    const data = { name, email: name+"@example.com", password: "ExampleTest123!" };
    const reg = await (await request.post(base+"/api/auth/register", {data})).json();
    const token = new URL(reg.verificationUrl).searchParams.get("verify");
    expect((await request.get(base+"/api/auth/verify?token="+token)).ok()).toBeTruthy();
    const session = await (await request.post(base+"/api/auth/login", {data})).json();
    const page = await browser.newPage({ viewport: {width:390,height:844} });
    page.setDefaultTimeout(6000);
    page.on("pageerror", e => console.error(e.message));
    await page.addInitScript(t => localStorage.setItem("splitink.auth.token", t), session.token);
    return {page, id:session.user.id, headers:{ Authorization:"Bearer "+session.token }};
  }
  const a = await account("Ana"), b = await account("Ben");
  const url = base+"/api/groups";
  const put = (actor,doc) => request.put(url,{headers:actor.headers,data:{groups:[doc]}});
  const read = async () => (await (await request.get(url,{headers:a.headers})).json()).groups[0];
  const doc = {group:{id:"trip", name:"Beach trip", memberIds:[a.id], emoji:"🌴", category:"Travel",
    createdAt:new Date().toISOString()}, expenses:[], settlements:[], activity:[]};
  expect((await put(a,doc)).ok()).toBeTruthy();
  await a.page.goto(base+"/groups/trip");
  await a.page.getByRole("button",{name:"Close dialog"}).click();
  await a.page.getByRole("button",{name:"Invite via QR"}).click({timeout:8000});
  const link = await a.page.getByLabel("Invite link").inputValue();
  await expect(a.page.locator("svg").filter({hasText:"Scan to join"})).toHaveCount(1);
  await b.page.goto(link);
  await b.page.getByRole("dialog").getByRole("button",{name:"Join group",exact:true}).click();
  await expect(b.page).toHaveURL(base+"/groups/trip");
  await expect(a.page.getByText("2 members",{exact:true}).first()).toBeAttached({timeout:3500});
  await a.page.reload();
  await Promise.all([a,b].map(async actor => {

    await actor.page.locator('a[href="/groups/trip/expenses/new"]').first().click();
    await actor.page.getByPlaceholder("e.g. Sunday brunch").fill(actor===a?"Lunch":"Bus");
    await actor.page.getByPlaceholder("0.00").first().fill("120");
  }));
  await Promise.all([a,b].map(actor=>actor.page.locator('button[type="submit"]').last().click()));
  await expect.poll(async () => (await read()).expenses.map(e=>e.title).sort(),{timeout:9000}).toEqual(["Bus","Lunch"]);
  await a.page.goto(base+"/balances");
  await a.page.getByRole("button",{name:"Record settlement",exact:true}).first().click();
  const form = a.page.getByRole("dialog");
  await form.getByPlaceholder("0.00").fill("60");
  await form.getByText("Bank transfer",{exact:true}).first().click();
  await a.page.getByText("GCash",{exact:true}).first().click();
  await form.getByRole("button",{name:"Submit for confirmation"}).click();
  await expect(a.page.getByRole("button",{name:"Cancel submission"})).toBeVisible();
  await a.page.reload();
  await expect.poll(async () => (await read()).settlements[0]?.review).toBe("pending");
  const forged = await read();
  forged.settlements[0].review = "confirmed";
  expect((await put(a,forged)).status()).toBe(403);
  await b.page.goto(base+"/balances");
  b.page.on("dialog", dialog => dialog.accept());
  await b.page.getByRole("button",{name:"Confirm receipt"}).click();
  await expect.poll(async () => (await read()).settlements[0].review).toBe("confirmed");
  await a.page.close();
  await b.page.close();
});
