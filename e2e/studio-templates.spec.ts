import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { noSidewaysScroll, ready, signInAs, stubSupabase, tapTargetsOk } from "./helpers";

/*
 * Studio S1 (dev page /dev/studio): every template × style at one size, with the client's brand (no brand
 * yet → the Warm starter look). Google Fonts gets an empty stylesheet (helpers), so text uses the fallback
 * font, measured the same way it's drawn.
 */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 768;

test("Studio templates: 6 layouts × 3 styles, every size, PNG matches the size", async ({
  page,
}, info) => {
  await stubSupabase(page);
  await signInAs(page);
  await ready(page, "/dev/studio");
  await expect(page.getByRole("heading", { name: "Studio templates", level: 1 })).toBeVisible();
  await expect(
    page.getByText("OBU Health has no brand yet: drawn with the Warm starter look."),
  ).toBeVisible();
  const tiles = page.getByRole("img", { name: /Myth vs fact/ });
  await expect(tiles).toHaveCount(18);
  // The quote template reads in order: label, the words in quotes, the brand.
  await expect(
    page.getByRole("img", {
      name: "SWIPE. “Myth vs fact: GLP-1 is a shortcut”. OBU Health",
      exact: true,
    }),
  ).toHaveCount(3);
  await expect(page.getByText(/· fits · smallest \d+px/).first()).toBeVisible();
  await expect(page.getByText("doesn’t fit")).toHaveCount(0);

  await noSidewaysScroll(page);
  if (isPhone(page)) await tapTargetsOk(page);
  await expect(page.getByRole("region", { name: "Statement" })).toHaveScreenshot(
    `studio-templates-statement-${info.project.name}.png`,
  );

  // 9:16, then a PNG at full size (1080 × 1920).
  await page.getByRole("radio", { name: "9:16" }).click();
  await expect(page.getByText(/Story 9:16 · 1080 × 1920/)).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "PNG" }).first().click(),
  ]);
  expect(download.suggestedFilename()).toBe("cover-light-9x16.png");
  const png = readFileSync((await download.path())!);
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1920]);

  // 16:9 (S6, X): every layout fits the wide size; the PNG is 1600 × 900.
  await page.getByRole("radio", { name: "16:9" }).click();
  await expect(page.getByText(/Wide 16:9 · 1600 × 900/)).toBeVisible();
  await expect(page.getByText("doesn’t fit")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Statement" })).toHaveScreenshot(
    `studio-templates-wide-${info.project.name}.png`,
  );
  const [wide] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "PNG" }).first().click(),
  ]);
  expect(wide.suggestedFilename()).toBe("cover-light-16x9.png");
  const widePng = readFileSync((await wide.path())!);
  expect([widePng.readUInt32BE(16), widePng.readUInt32BE(20)]).toEqual([1600, 900]);

  // Editing the headline re-fits every tile.
  await page
    .getByRole("textbox", { name: "Headline" })
    .fill("Three things nobody tells you about starting a plan that lasts");
  await expect(page.getByRole("img", { name: /Three things nobody tells you/ })).toHaveCount(18);
  await expect(page.getByText("doesn’t fit")).toHaveCount(0);
});
