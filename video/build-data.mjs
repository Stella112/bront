// Bundles voiceover timings, shot boxes and real judge output into data.js for stage.html
import { readFileSync, writeFileSync } from "node:fs";
const vo = JSON.parse(readFileSync("audio/vo.json", "utf8"));
const shots = JSON.parse(readFileSync("shots/index.json", "utf8"));
const judge = readFileSync("C:/Users/Admin/AppData/Local/Temp/claude/47b31b9535843bbf/7255594a-385a-457c-a009-29a555063f9e/scratchpad/judge2.txt", "utf8")
  .split(/\r?\n/).filter((l) => /^PASS /.test(l)).map((l) => l.replace(/\s+/g, " ").slice(0, 118));
const summary = readFileSync("C:/Users/Admin/AppData/Local/Temp/claude/47b31b9535843bbf/7255594a-385a-457c-a009-29a555063f9e/scratchpad/judge2.txt", "utf8").match(/\d+\/\d+ PASS/)[0];
writeFileSync("data.js", `window.VO=${JSON.stringify(vo)};window.SHOTS=${JSON.stringify(shots)};window.JUDGE=${JSON.stringify(judge)};window.JUDGE_SUMMARY=${JSON.stringify(summary)};`);
console.log(vo.length, "scenes,", judge.length, "judge lines,", summary);
