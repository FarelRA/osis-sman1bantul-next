import { chromium } from "@playwright/test";
const ctx = await chromium.launchPersistentContext("/tmp/opencode/helium-ai-profile",{executablePath:"/usr/bin/helium-browser",headless:false,args:["--no-sandbox"]});
const page = ctx.pages()[0] ?? await ctx.newPage();
page.on("pageerror",e=>console.log("PAGEERR",String(e).slice(0,200)));
const next = async () => { await page.getByRole("button",{name:/lanjut|continue|kirim|submit/i}).first().click(); await page.waitForTimeout(3500); };
await page.goto("http://localhost:3000/");
await page.evaluate(() => localStorage.clear());
await page.goto("http://localhost:3000/register/reg-sintesa-2026");
await page.getByLabel(/Nama Lengkap/).waitFor({timeout: 30000});
await page.getByLabel(/Nama Lengkap/).fill("E2E Tester");
await page.getByLabel(/Sekolah/).fill("SMPN 1 Bantul");
await page.getByLabel(/Alamat/).fill("Bantul, Yogyakarta");
await next();
console.log("STEP2:", (await page.locator("body").innerText()).slice(0,180).replace(/\n+/g," | "));
const phone = "0812" + String(Date.now()).slice(-7);
await page.getByLabel(/WhatsApp/, { exact: true }).fill(phone);
await page.getByLabel(/Alamat Email/).fill(`e2e${Date.now()}@example.com`);
await page.getByLabel(/Berkebutuhan Khusus/).click();
await page.waitForTimeout(1200);
await page.getByRole("option",{name:"Tidak"}).click();
await next();
console.log("STEP3:", (await page.locator("body").innerText()).slice(0,180).replace(/\n+/g," | "));
await page.getByLabel(/Nama Orang Tua/).fill("Orang Tua Tester");
await page.getByLabel(/WhatsApp Orang Tua/).fill(phone);
await next();
console.log("DOCSTAGE:", (await page.locator("body").innerText()).slice(0,260).replace(/\n+/g," | "));
await page.locator('input[type="file"]').first().setInputFiles("/tmp/opencode/ai-assets/doc-id.png");
await page.waitForTimeout(5000);
console.log("AFTERDOC:", (await page.locator("body").innerText()).slice(0,300).replace(/\n+/g," | "));
const onlineBtn = page.getByRole("button",{name:/online/i}).first();
if (await onlineBtn.isVisible().catch(()=>false)) { await onlineBtn.click(); await page.waitForTimeout(3000); }
console.log("PAYSTAGE:", (await page.locator("body").innerText()).slice(0,300).replace(/\n+/g," | "));
await page.locator('input[type="file"]').first().setInputFiles("/tmp/opencode/ai-assets/payment-proof.png");
console.log("PROOF_UPLOADED waiting for AI...");
for (let i=0;i<12;i++) {
  await page.waitForTimeout(8000);
  const body = await page.locator("body").innerText();
  if (/terverifikasi|verified|Pendaftaran selesai|berhasil/i.test(body)) { console.log("DONE_TEXT:", body.slice(0,300).replace(/\n+/g," | ")); break; }
  if (i===11) console.log("TIMEOUT_BODY:", body.slice(0,400).replace(/\n+/g," | "));
}
await ctx.close(); console.log("DONE");
