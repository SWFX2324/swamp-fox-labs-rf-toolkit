// Opens every page of the app and checks that it renders its main content with
// no script errors. Requests to other sites (map tiles, terrain) are blocked, so
// the result doesn't depend on outside servers; the console errors those
// blocked requests cause are expected and ignored.

import { type Page, expect, test } from "@playwright/test";

const BASE = "/swamp-fox-labs-rf-toolkit/";

/** Each page: its address after the "#", a name for the report, and something only it shows once rendered. */
const PAGES: [hash: string, name: string, shows: string][] = [
  ["", "Home", ".tool-card"],
  ["plan", "Plan", ".plan-map"],
  ["link", "VHF/UHF Link Analysis", ".lb-map"],
  ["coverage", "VHF/UHF Coverage Analysis", ".lb-map"],
  ["mesh", "MANET Mesh Planner", ".lb-map"],
  ["satlink", "Satellite Link Analysis", ".lb-stage"],
  ["sat", "Terminal Pointing Tool", ".lb-map"],
  ["antenna", "Antenna Planning Tool", ".antenna-diagram svg"],
  ["coax", "Coaxial Attenuation Planning Tool", '[data-out="compare"] tr'],
  ["power", "Power Requirements Planning Tool", '[data-out="items"] .power-item'],
  ["convert", "Unit of Measure Conversion Tool", ".converter .card"],
  ["cosite", "Interference Planner", ".cs-row"],
  ["cotm", "Comms on the Move", ".cotm-map"],
  ["ipnet", "IP Networks", ".osi-grid"],
  ["hf", "HF Planner", ".hf-page .card"],
  ["ready", "Ready Check", ".ready-verdict:not(:empty)"],
  ["troubleshoot", "Troubleshooter", ".ts-symptom"],
  ["settings", "Settings", '[data-out="summary"] .tile'],
  ["about", "About", ".about-section"],
];

/** Starts collecting script errors and console errors, and blocks requests to other sites. */
async function watch(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`Script error: ${e.message}`));
  page.on("console", (m) => {
    // Blocked outside requests log "Failed to load resource"; that's expected here.
    if (m.type() === "error" && !/Failed to load resource|ERR_FAILED|net::/i.test(m.text())) errors.push(`Console error: ${m.text()}`);
  });
  await page.route(/^https?:\/\/(?!localhost[:/]|127\.0\.0\.1[:/])/, (route) => route.abort());
  return errors;
}

for (const [hash, name, shows] of PAGES) {
  test(`${name} opens and renders without errors`, async ({ page }) => {
    const errors = await watch(page);
    await page.goto(`${BASE}${hash ? `#${hash}` : ""}`);
    await expect(page.locator(shows).first()).toBeVisible();
    // The page shows real content, not an empty shell.
    expect((await page.locator("#app").innerText()).trim().length).toBeGreaterThan(40);
    // Maps and charts finish setting up a moment after the page appears.
    await page.waitForTimeout(1500);
    expect(errors).toEqual([]);
  });
}

test("moving between every page leaves no errors behind", async ({ page }) => {
  const errors = await watch(page);
  await page.goto(BASE);
  for (const [hash, , shows] of PAGES) {
    await page.evaluate((h) => (location.hash = h), hash);
    await expect(page.locator(shows).first()).toBeVisible();
  }
  await page.waitForTimeout(1000);
  expect(errors).toEqual([]);
});
