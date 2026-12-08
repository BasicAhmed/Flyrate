import { chromium, devices } from "playwright";
const base = "http://localhost:3000";
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["iPhone 13"], locale: "ar" });
await ctx.addInitScript(() => {
  localStorage.setItem("flyrate:sender", JSON.stringify({ name: "Ahmed Hassan", phone: "+60 12 345 6789" }));
  localStorage.setItem("flyrate:accounts", JSON.stringify([{ id: "a1", to: "MYR", method: "duitnow", fields: { name: "Ahmed Hassan", duitnow: "0123456789" }, mine: true, usedAt: 1 }]));
  if (!sessionStorage.getItem("seeded")) {
    localStorage.setItem("flyrate:calc", JSON.stringify({ from: "SDG", to: "MYR", amount: "9,000,000" }));
    sessionStorage.setItem("seeded", "1");
  }
});
const p = await ctx.newPage();
const shot = async (n) => { await p.waitForTimeout(900); await p.screenshot({ path: `shots/${n}.png` }); };
await p.goto(base + "/", { waitUntil: "networkidle" });
await shot("1-home");
await p.locator("#calculator").scrollIntoViewIfNeeded();
await p.evaluate(() => document.getElementById("calc-send")?.scrollIntoView({ block: "start" }));
await p.evaluate(() => window.scrollBy(0, -90));
await shot("2-calc-near-vip");
await p.getByText("رفع المبلغ").first().click();
await shot("3-calc-vip");
await p.getByRole("button", { name: /اطلب الآن/ }).first().click();
await shot("4-checkout-step1");
await p.getByRole("button", { name: "متابعة" }).click();
await shot("5-checkout-step2");
await p.goto(base + "/me", { waitUntil: "networkidle" });
await shot("6-me");
await ctx.addInitScript(() => localStorage.setItem("flyrate-theme", "dark"));
await p.goto(base + "/", { waitUntil: "networkidle" });
await shot("7-home-dark");
await b.close();
