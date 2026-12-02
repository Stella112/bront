// Renders stage.html frame by frame (deterministic seek) and pipes JPEG frames into ffmpeg.
//   node render.mjs stills 3 12 40      -> out/still-<t>.jpg
//   node render.mjs video               -> out/frames.mp4 (silent), out/timeline.json
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const FPS = 30;
const [mode, ...rest] = process.argv.slice(2);
mkdirSync("out", { recursive: true });
const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, args: ["--force-color-profile=srgb"] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
p.on("console", (m) => { if (m.type() === "warning" || m.type() === "error") console.log("[page]", m.text()); });
await p.goto(pathToFileURL(process.cwd() + "/stage.html").href, { waitUntil: "networkidle" });
const info = await p.evaluate(() => window.ready);
console.log("total", info.total.toFixed(2), "s");
writeFileSync("out/timeline.json", JSON.stringify(info, null, 1));

if (mode === "stills") {
  for (const t of rest.map(Number)) {
    await p.evaluate((t) => window.seek(t), t);
    await p.screenshot({ path: `out/still-${t}.jpg`, type: "jpeg", quality: 85 });
  }
} else {
  const N = Math.ceil(info.total * FPS);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", String(FPS), "out/frames.mp4"], { stdio: ["pipe", "inherit", "inherit"] });
  const t0 = Date.now();
  for (let f = 0; f < N; f++) {
    await p.evaluate((t) => window.seek(t), f / FPS);
    const buf = await p.screenshot({ type: "jpeg", quality: 94 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if (f % 300 === 0) console.log(`frame ${f}/${N} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  console.log("done", ((Date.now() - t0) / 1000).toFixed(0), "s");
}
await b.close();
