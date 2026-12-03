import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const headers = { "x-sbg-console": "1" };
const screenshotSizes = [[1280, 720], [1366, 768], [1920, 1080], [390, 844]];
const indexHtml = '<!doctype html><link rel="stylesheet" href="/assets/site.css"><script type="module" src="/assets/site.js"></script><h1>Workshop fixture</h1><img src="/assets/site.svg" alt="Workshop image"><button>Start game</button><output></output>';

function card(page: Page, name: string) {
  return page.locator("section.card").filter({ has: page.getByRole("heading", { name, exact: true }) });
}

test("real S3 workshop, website origin and localized controls", async ({ page, request }, testInfo) => {
  test.skip(!process.env.SBG_E2E_BASE_URL, "Set SBG_E2E_BASE_URL to an isolated lab instance");
  const bucket = "sbg-workshop-" + randomBytes(4).toString("hex");
  const bucketPath = "/api/v1/s3/buckets/" + bucket;
  const remoteRequests: string[] = [];
  page.context().on("request", item => {
    if (/^https?:/.test(item.url()) && !/(127\.0\.0\.1|\.localhost)(:\d+)?\//.test(item.url())) remoteRequests.push(item.url());
  });

  try {
    expect((await request.get("/healthz")).ok()).toBeTruthy();
    await page.goto("/");
    await expect(page.locator(".community")).toContainText("AWS Student Builder Group");
    await page.getByRole("button", { name: "Access Grants", exact: true }).click();
    await expect(page.getByText(/Access Grants in a future lesson/)).toBeVisible();
    await expect(page.getByText("Emulator connected", { exact: true }).first()).toBeVisible();
    await page.getByRole("searchbox").fill("s3");
    await page.getByRole("search").getByRole("button", { name: "Amazon S3" }).click();
    await page.getByRole("link", { name: "Create bucket" }).click();
    await page.getByLabel("Bucket name", { exact: true }).fill("Invalid");
    await page.getByRole("button", { name: "Create bucket", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("lowercase letters");
    await page.getByLabel("Bucket name", { exact: true }).fill(bucket);
    await page.getByRole("button", { name: "Create bucket", exact: true }).click();
    await page.getByRole("link", { name: "View details" }).click();
    await expect(page.getByRole("heading", { name: bucket })).toBeVisible();

    await page.getByRole("button", { name: "Upload", exact: true }).first().click();
    const dialog = page.getByRole("dialog");
    const dist = testInfo.outputPath("dist");
    const assets = join(dist, "assets");
    await mkdir(assets, { recursive: true });
    await Promise.all([
      writeFile(join(dist, "index.html"), indexHtml),
      writeFile(join(dist, "error.html"), "<h1>Workshop 404</h1>"),
      writeFile(join(assets, "site.css"), "h1 {color: rgb(17, 62, 89)}"),
      writeFile(join(assets, "site.js"), `
        document.body.dataset.loaded = 'yes';
        document.querySelector('button').addEventListener('click', async () => {
          const output = document.querySelector('output');
          try {
            const response = await fetch(new URL('./engine.wasm', import.meta.url));
            const { instance } = await WebAssembly.instantiateStreaming(response);
            output.textContent = instance.exports.createGameState() === 42 ? 'Game ready' : 'Unexpected state';
          } catch (error) {
            output.textContent = String(error);
          }
        });
      `),
      writeFile(join(assets, "engine.wasm"), Buffer.concat([
        Buffer.from("0061736d010000000105016000017f030201000713010f", "hex"),
        Buffer.from("createGameState"),
        Buffer.from("00000a06010400412a0b", "hex"),
      ])),
      writeFile(join(assets, "site.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12" fill="blue"/></svg>'),
    ]);
    await page.getByLabel("Add folder", { exact: true }).setInputFiles(dist);
    await expect(page.getByRole("cell", { name: "assets/site.js", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Delete assets/engine.wasm", exact: true }).click();
    await page.getByLabel("Add folder", { exact: true }).setInputFiles(assets);
    await expect(page.getByRole("cell", { name: "assets/engine.wasm", exact: true })).toHaveCount(1);
    await expect(page.getByRole("cell", { name: "assets/assets/engine.wasm", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Upload", exact: true }).click();
    await expect(page.getByText(/Upload succeeded: 6 files/)).toBeVisible();
    const engine = await request.put(bucketPath + "/object?key=assets/engine.wasm", {
      headers: { ...headers, "content-type": "application/octet-stream", "x-sbg-content-type": "application/octet-stream" },
      data: await readFile(join(assets, "engine.wasm")),
    });
    expect(engine.status()).toBe(201);
    await page.getByRole("button", { name: "Return to folder" }).click();
    await page.getByRole("button", { name: "assets/", exact: true }).click();
    await page.getByRole("button", { name: "Upload", exact: true }).first().click();
    await expect(page.getByText("s3://" + bucket + "/assets/", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "upload to the bucket root." })).toHaveAttribute("href", "/buckets/" + bucket + "/upload");
    await page.locator('input[type=file][hidden]').setInputFiles({ name: "note #1.txt", buffer: Buffer.from("Local preview"), mimeType: "text/plain" });
    await page.getByRole("button", { name: "Upload", exact: true }).click();
    await page.getByRole("button", { name: "Return to folder" }).click();
    await page.getByRole("button", { name: "note #1.txt", exact: true }).click();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Object details" })).toBeVisible();
    await page.goBack();
    await page.getByRole("checkbox", { name: "Select note #1.txt" }).check();
    await page.getByRole("button", { name: "Copy URL", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Copied local preview URL" })).toContainText("note+%231.txt");
    const popup = page.waitForEvent("popup");
    await page.getByRole("link", { name: "Open", exact: true }).click();
    const preview = await popup;
    await expect(preview.getByText("Local preview", { exact: true })).toBeVisible();
    await preview.close();
    await page.getByPlaceholder("Find objects by prefix").fill("site.c");
    await expect(page.getByRole("button", { name: "site.css", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "site.js", exact: true })).toHaveCount(0);
    await page.getByRole("checkbox", { name: "Select site.css" }).check();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download", exact: true }).click();
    expect((await download).suggestedFilename()).toBe("site.css");
    await page.getByRole("button", { name: "Create folder", exact: true }).click();
    await dialog.getByLabel("Folder name").fill("nested");
    await dialog.getByRole("button", { name: "Create folder", exact: true }).click();
    await expect(page.getByText(/Successfully created folder/)).toBeVisible();

    await page.getByRole("link", { name: "Properties", exact: true }).click();
    await card(page, "Static website hosting").getByRole("button", { name: "Edit" }).click();
    await dialog.getByLabel("Enable", { exact: true }).check();
    await dialog.getByLabel("Index document").fill("index.html");
    await dialog.getByLabel(/Error document/).fill("error.html");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    const link = card(page, "Static website hosting").locator('a[target="_blank"]');
    await expect(link).toBeVisible();
    const url = (await link.getAttribute("href"))!;
    const visitor = await page.context().newPage();
    expect((await visitor.goto(url))?.status()).toBe(403);

    await page.getByRole("link", { name: "Permissions", exact: true }).click();
    const blockCard = card(page, "Block Public Access settings for this bucket");
    const blockAll = dialog.getByLabel("Block all public access");
    const blockPolicy = dialog.getByLabel("Block new bucket policies that grant public access");
    const saveBlock = () => dialog.getByRole("button", { name: "Save changes" }).click();
    const confirmBlock = async () => {
      const confirm = dialog.getByRole("button", { name: "Confirm", exact: true });
      await expect(confirm).toBeDisabled();
      await dialog.getByLabel("Confirmation").fill("confirm");
      await confirm.click();
      await expect(dialog).toHaveCount(0);
    };
    await blockCard.getByRole("button", { name: "Edit" }).click();
    await blockPolicy.uncheck();
    await expect(blockAll).toHaveJSProperty("indeterminate", true);
    await saveBlock();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(blockPolicy).not.toBeChecked();
    await saveBlock();
    await confirmBlock();
    const settings = await (await request.get(bucketPath, { headers })).json();
    expect(settings.block).toEqual({
      BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: false, RestrictPublicBuckets: true,
    });
    await blockCard.getByRole("button", { name: "Edit" }).click();
    await blockAll.check();
    await blockAll.uncheck();
    await saveBlock();
    await confirmBlock();
    expect((await visitor.goto(url))?.status()).toBe(403);
    await card(page, "Bucket policy").getByRole("link", { name: "Edit" }).click();
    const editor = page.getByLabel("Bucket policy", { exact: true });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Edit bucket policy" })).toBeVisible();
    await expect(editor).toHaveValue("");
    await editor.fill("{");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByText("Guide to writing your policy", { exact: true }).click();
    await expect(page.getByText("s3:GetObject", { exact: true })).toBeVisible();
    await editor.fill(JSON.stringify({
      Version: "2012-10-17",
      Statement: [{ Sid: "WorkshopPublicRead", Effect: "Allow", Principal: "*", Action: "s3:GetObject", Resource: `arn:aws:s3:::${bucket}/*` }],
    }, null, 2));
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(editor).toHaveCount(0);
    await expect(card(page, "Bucket policy").getByText("WorkshopPublicRead", { exact: false })).toBeVisible();
    expect((await visitor.goto(url))?.status()).toBe(200);
    await expect(visitor.getByRole("heading", { name: "Workshop fixture" })).toHaveCSS("color", "rgb(17, 62, 89)");
    await expect(visitor.locator("body")).toHaveAttribute("data-loaded", "yes");
    await expect.poll(() => visitor.getByRole("img").evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(12);
    await visitor.getByRole("button", { name: "Start game" }).click();
    await expect(visitor.locator("output")).toHaveText("Game ready");
    expect((await visitor.goto(url + "missing.html"))?.status()).toBe(404);
    await expect(visitor.getByText("Workshop 404")).toBeVisible();
    expect((await request.get("/api/v1/s3/buckets", { headers: { ...headers, origin: new URL(url).origin } })).status()).toBe(403);
    expect((await request.get("/api/v1/s3/buckets")).status()).toBe(403);

    const update = await request.put(bucketPath + "/object?key=index.html", {
      headers: { ...headers, "content-type": "application/octet-stream", "x-sbg-content-type": "text/html" },
      data: Buffer.from("<h1>Updated workshop</h1>"),
    });
    expect(update.status(), await update.text()).toBe(201);
    await visitor.goto(url);
    await expect(visitor.getByText("Updated workshop")).toBeVisible();
    await card(page, "Bucket policy").getByRole("button", { name: "Delete", exact: true }).click();
    await dialog.getByLabel("Confirmation").fill(bucket);
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(card(page, "Bucket policy")).toContainText("No policy to display.");
    expect((await visitor.goto(url))?.status()).toBe(403);
    await visitor.close();

    await page.goto("/");
    await page.getByPlaceholder("Find buckets by name").fill(bucket);
    await page.getByRole("radio", { name: "Select " + bucket }).check();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await dialog.getByLabel("Confirmation").fill(bucket);
    await dialog.getByRole("button", { name: "Delete bucket" }).click();
    await expect(page.getByRole("alert")).toContainText("bucket you tried to delete is not empty");
    await page.getByRole("button", { name: "Empty", exact: true }).click();
    await dialog.getByLabel("Confirmation").fill("permanently delete");
    await dialog.getByRole("button", { name: "Empty", exact: true }).click();
    await expect(page.getByText(/Successfully emptied bucket/)).toBeVisible();

    await page.getByText("Settings", { exact: true }).click();
    await page.getByLabel("Language", { exact: true }).selectOption("pt-BR");
    await page.getByLabel("Tema", { exact: true }).selectOption("dark");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("heading", { name: /Buckets de uso geral/ })).toBeVisible();
    expect(remoteRequests).toEqual([]);
  } finally {
    await request.post(bucketPath + "/empty", { headers, data: { confirmation: "permanently-delete" } });
    await request.delete(bucketPath, { headers, data: { confirmation: bucket } });
  }
});

test("permanent deletion of a prefix includes all versions", async ({ request }) => {
  test.skip(!process.env.SBG_E2E_BASE_URL, "Set SBG_E2E_BASE_URL to an isolated lab instance");
  const bucket = "sbg-versions-" + randomBytes(4).toString("hex");
  const path = "/api/v1/s3/buckets/" + bucket;
  try {
    expect((await request.post("/api/v1/s3/buckets", { headers, data: { name: bucket, region: "us-east-1", block: true, versioning: true } })).status()).toBe(201);
    for (const data of ["v1", "v2"]) {
      expect((await request.put(path + "/object?key=folder/keep.txt", {
        headers: { ...headers, "content-type": "application/octet-stream" }, data: Buffer.from(data),
      })).status()).toBe(201);
    }
    const removal = await request.post(path + "/delete-objects", {
      headers, data: { confirmation: "permanently-delete", items: [{ key: "folder/", prefix: true }] },
    });
    expect(removal.ok()).toBeTruthy();
    expect(await removal.json()).toEqual({ deleted: 2, failed: [] });
    expect((await request.delete(path, { headers, data: { confirmation: bucket } })).status()).toBe(204);
  } finally {
    await request.post(path + "/empty", { headers, data: { confirmation: "permanently-delete" } });
    await request.delete(path, { headers, data: { confirmation: bucket } });
  }
});

test("visual checks in both themes and four dimensions", async ({ page, request }, testInfo) => {
  test.skip(!process.env.SBG_E2E_BASE_URL, "Set SBG_E2E_BASE_URL to an isolated lab instance");
  test.setTimeout(300000);
  const bucket = "meu-primeiro-bucket";
  const api = "/api/v1/s3/buckets/" + bucket;
  const route = "/buckets/" + bucket;
  const created = await request.post("/api/v1/s3/buckets", { headers, data: { name: bucket, region: "us-east-1", block: true, versioning: false } });
  expect(created.status(), "Use a fresh disposable emulator to generate the visual fixtures").toBe(201);
  try {
    for (const [key, size, contentType] of [["index.html", 2150, "text/html"], ["imagens/", 0, "application/octet-stream"], ["imagens/logo.png", 48210, "image/png"]] as const) {
      expect((await request.put(api + "/object?" + new URLSearchParams({ key }), {
        headers: { ...headers, "content-type": "application/octet-stream", "x-sbg-content-type": contentType },
        data: Buffer.alloc(size, 65),
      })).status()).toBe(201);
    }
    for (const [width, height] of screenshotSizes) {
      await page.setViewportSize({ width, height });
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await page.addInitScript(() => localStorage.setItem("sbg.theme", "system"));
        async function capture(screen: string) {
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
          const filename = `${screen}-${colorScheme}-${width}x${height}.png`;
          await page.screenshot({ path: testInfo.outputPath(filename), animations: "disabled" });
          if (process.env.SBG_VISUAL_BASELINES === "1" && width === 1366) {
            await expect(page).toHaveScreenshot(filename, { mask: [page.locator("[data-dynamic-date]")], animations: "disabled" });
          }
        }
        const dialog = page.getByRole("dialog");
        const cancel = () => dialog.getByRole("button", { name: "Cancel", exact: true }).click();
        await page.goto("/");
        await page.getByRole("radio", { name: "Select " + bucket }).check();
        await capture("buckets");
        await page.getByRole("button", { name: "Empty", exact: true }).click();
        await expect(dialog).toBeVisible(); await capture("empty-bucket"); await cancel();
        await page.getByRole("button", { name: "Delete", exact: true }).click();
        await expect(dialog).toBeVisible(); await capture("delete-bucket"); await cancel();
        await page.goto("/buckets/create");
        await expect(page.getByRole("heading", { name: "Create bucket", exact: true })).toBeVisible();
        await capture("create-bucket");
        await page.goto(route);
        await expect(page.getByRole("button", { name: "index.html", exact: true })).toBeVisible();
        await capture("bucket-details");
        await page.getByRole("button", { name: "Create folder", exact: true }).click();
        await expect(dialog).toBeVisible(); await capture("create-folder"); await cancel();
        await page.getByRole("checkbox", { name: "Select index.html" }).check();
        await page.getByRole("button", { name: "Delete", exact: true }).click();
        await expect(dialog).toBeVisible(); await capture("delete-objects"); await cancel();
        await page.getByRole("button", { name: "imagens/", exact: true }).click();
        await expect(page.getByRole("button", { name: "logo.png", exact: true })).toBeVisible();
        await capture("objects-prefix");
        await page.getByRole("link", { name: "Properties", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Static website hosting", exact: true })).toBeVisible();
        await capture("properties");
        await page.getByRole("link", { name: "Permissions", exact: true }).click();
        await expect(card(page, "Bucket policy").getByRole("link", { name: "Edit" })).toBeEnabled();
        await capture("permissions");
        await card(page, "Bucket policy").getByRole("link", { name: "Edit" }).click();
        await expect(page.getByLabel("Bucket policy", { exact: true })).toBeVisible();
        await capture("edit-policy");
      }
    }
  } finally {
    await request.post(api + "/empty", { headers, data: { confirmation: "permanently-delete" } });
    await request.delete(api, { headers, data: { confirmation: bucket } });
  }
});
