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
  test.setTimeout(90000);
  const errors=[];
  async function account(name) {
    const data = { name, email: name+"@example.com", password: "ExampleTest123!" };
    const reg = await (await request.post(base+"/api/auth/register", {data})).json();
    const token = new URL(reg.verificationUrl).searchParams.get("verify");
    expect((await request.get(base+"/api/auth/verify?token="+token)).ok()).toBeTruthy();
    const session = await (await request.post(base+"/api/auth/login", {data})).json();
    const page = await browser.newPage({ viewport: {width:390,height:844} });
    page.setDefaultTimeout(6000);
    page.on("pageerror", e => errors.push(e.message));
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
  await form.locator('input[type="file"]').setInputFiles("public/icon-192.png");
  await expect(form.getByAltText("transfer proof")).toBeVisible();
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
  await expect(b.page.getByAltText("transfer proof")).toBeVisible();
  const tampered = await read();
  tampered.group.name="Changed";
  expect((await put(b,tampered)).status()).toBe(403);
  const c=await account("Cara");
  const invite=actor=>request.post(url+"/trip/members",{headers:actor.headers,data:{email:"cara@example.com"}});
  expect((await invite(b)).status()).toBe(403);
  expect((await invite(a)).ok()).toBeTruthy();
  expect((await (await request.get(url,{headers:c.headers})).json()).groups).toEqual([]);
  await c.page.goto(base+"/groups");
  await c.page.getByRole("button",{name:"Close dialog"}).click();
  await c.page.getByRole("button",{name:"Decline"}).click();
  await expect.poll(async()=> (await read()).group.pendingMemberIds).toEqual([]);
  expect((await invite(a)).ok()).toBeTruthy();
  await c.page.reload();
  await c.page.getByRole("button",{name:"Accept",exact:true}).click();
  await expect.poll(async()=> (await read()).group.memberIds).toContain(c.id);
  await c.page.goto(base+"/groups/trip");
  await c.page.getByText("My receiving QR codes").click();
  await c.page.locator('input[type="file"]').first().setInputFiles("public/icon-192.png");
  await expect.poll(async()=> (await read()).group.wallets?.[c.id]?.GCash?.dataUrl).toBeTruthy();
  await c.page.getByText("Monthly report and exports").click();
  const download=c.page.waitForEvent("download");
  await c.page.getByRole("button",{name:"Download CSV"}).click();
  expect((await download).suggestedFilename()).toBe("spliceit-report.csv");
  await c.page.goto(base+"/settings");
  c.page.on("dialog",dialog=>dialog.accept());
  const records=c.page.waitForEvent("download");
  await c.page.getByRole("button",{name:"Download my records"}).click();
  expect((await records).suggestedFilename()).toBe("spliceit-records.json");
  await c.page.goto(base+"/groups/trip/expenses/new");
  const image=await c.page.evaluate(()=>{
    const canvas=document.createElement("canvas");
    canvas.width=800;canvas.height=240;
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="white";ctx.fillRect(0,0,800,240);
    ctx.fillStyle="black";ctx.font="44px monospace";
    ctx.fillText("Coffee       45.00",40,70);
    ctx.fillText("Bread        30.00",40,140);
    ctx.fillText("Total        75.00",40,210);
    return canvas.toDataURL().split(",")[1];
  });
  await c.page.locator("#receipt-input").setInputFiles({name:"bill.png",mimeType:"image/png",buffer:Buffer.from(image,"base64")});
  await c.page.locator("summary").filter({hasText:"Split by item"}).click();
  await c.page.getByRole("button",{name:"Scan receipt"}).click();
  await expect(c.page.getByLabel("Price 1",{exact:true})).toHaveValue("45.00",{timeout:15000});
  await c.page.getByRole("button",{name:"Apply items"}).click();
  await c.page.getByPlaceholder("e.g. Sunday brunch").fill("Breakfast");
  await c.page.locator('button[type="submit"]').last().click();
  await expect.poll(async()=> (await read()).expenses.find(e=>e.title==="Breakfast")?.amount).toBe(75);
  await expect(c.page.getByText("Bill items")).toBeVisible();
  expect(errors).toEqual([]);
  await c.page.close();
  await a.page.close();
  await b.page.close();
});

test("appearance previews, saves to the profile and reverts unsaved changes", async ({page,request}) => {
  const data = {name:"Iris",email:"iris@example.com",password:"ExampleTest123!"};
  const reg = await (await request.post(base+"/api/auth/register",{data})).json();
  const token = new URL(reg.verificationUrl).searchParams.get("verify");
  await request.get(base+"/api/auth/verify?token="+token);
  const session = await (await request.post(base+"/api/auth/login",{data})).json();
  await page.setViewportSize({width:375,height:812});
  await page.addInitScript(t => {
    localStorage.setItem("splitink.auth.token",t);
    localStorage.setItem("splitink.help.seen","1");
  },session.token);
  await page.goto(base+"/settings");
  const choose = name => page.getByRole("button",{name,exact:true}).last().click();
  const root = page.locator("html");
  await choose("Ocean");
  await choose("Plain");
  await choose("Sans");
  await page.getByText("Reduce motion",{exact:true}).click();
  await choose("Dark");
  await expect(root).toHaveAttribute("data-palette","ocean");
  await expect(root).toHaveAttribute("data-reduce-motion","");
  await expect(root).toHaveCSS("background-color","rgb(12, 35, 54)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await choose("Save changes");
  await expect.poll(async () => {
    const state = await request.get(base+"/api/state",{headers:{Authorization:"Bearer "+session.token}});
    return (await state.json()).profile.palette;
  }).toBe("ocean");
  await page.reload();
  await expect(page.getByRole("button",{name:"Ocean"})).toHaveAttribute("aria-pressed","true");
  await expect(root).toHaveAttribute("data-typeface","sans");
  await expect(root).toHaveAttribute("data-plop-surface","plain");
  await choose("AMOLED");
  await expect(root).toHaveCSS("background-color","rgb(0, 0, 0)");
  await expect(page.locator("header.sticky")).toHaveCSS("background-color","rgb(0, 0, 0)");
  for (const [label, family] of [["Inter","Inter"],["Open Mono","OpenMono"],["JetBrains Mono","JetBrains Mono"]]) {
    await choose(label);
    const loaded = await page.evaluate(async family => {
      const faces = await document.fonts.load('16px "' + family + '"');
      return faces.length > 0 && getComputedStyle(document.body).fontFamily.includes(family);
    },family);
    expect(loaded).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  }
  await choose("Restore defaults");
  await expect(root).toHaveAttribute("data-palette","classic");
  await page.getByRole("link",{name:"Home",exact:true}).click();
  await expect(root).toHaveAttribute("data-palette","ocean");
  await page.reload();
  await expect(root).toHaveAttribute("data-amoled","");
  await expect(page.locator(".plop-surface").first()).toHaveCSS("background-color","rgb(0, 0, 0)");
});
