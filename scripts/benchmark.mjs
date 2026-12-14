// Measures token savings on YOUR vault. Needs the app running.   node scripts/benchmark.mjs [questions-file]
// For each question: tokens SecondBrain returned (served) vs tokens an agent would spend opening the matching notes whole (naive).
import fs from "fs";
import { call } from "../cli/common.mjs";

const stats = async () => (await call("/stats")).data.total;
const status = await call("/status");
if (!status) { console.error("Start SecondBrain first."); process.exit(1); }

let questions;
if (process.argv[2]) questions = fs.readFileSync(process.argv[2], "utf8").split("\n").map((s) => s.trim()).filter(Boolean);
else {
  // no file: build questions from random note titles so the benchmark works on any vault
  const recent = (await call("/recent?n=200")).data;
  const pick = [];
  for (let i = 0; i < recent.length && pick.length < 12; i += Math.max(1, Math.floor(recent.length / 12))) pick.push(recent[i].title);
  questions = pick.map((t) => "what does " + t.replace(/[-_]+/g, " ") + " say");
}

let tServed = 0, tNaive = 0;
console.log("question".padEnd(62), "served".padStart(8), "naive".padStart(9), "saved");
for (const qn of questions) {
  const before = await stats();
  await call(`/context?q=${encodeURIComponent(qn)}&n=6&max_tokens=2500`, { agent: "benchmark" });
  const after = await stats();
  const s = after.served - before.served, n = after.naive - before.naive;
  tServed += s; tNaive += n;
  console.log(qn.slice(0, 60).padEnd(62), String(s).padStart(8), String(n).padStart(9), (n ? Math.round((1 - s / n) * 100) + "%" : "-").padStart(6));
}
console.log("-".repeat(90));
console.log("TOTAL".padEnd(62), String(tServed).padStart(8), String(tNaive).padStart(9), (tNaive ? Math.round((1 - tServed / tNaive) * 100) + "%" : "-").padStart(6));
console.log(`\n${questions.length} questions. Estimates use ~4 characters per token. "naive" = opening each matching note in full.`);
