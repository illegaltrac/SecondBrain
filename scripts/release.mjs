#!/usr/bin/env node
// One command to ship an update: bump the version, add the changelog entry, test, commit, tag and push.
// The tag starts the GitHub release build; installed copies then update themselves and show this changelog entry.
//   node scripts/release.mjs patch "Fixed X" "Added Y"      (or minor / major / an exact version like 0.4.0)
import fs from "node:fs";
import { execSync } from "node:child_process";

const [bump = "patch", ...lines] = process.argv.slice(2);
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const [a, b, c] = pkg.version.split(".").map(Number);
const next = /^\d+\.\d+\.\d+$/.test(bump) ? bump : bump === "major" ? `${a + 1}.0.0` : bump === "minor" ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
if (!lines.length) { console.error('Give at least one changelog line: node scripts/release.mjs patch "What changed"'); process.exit(1); }

pkg.version = next;
fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
const log = fs.readFileSync("CHANGELOG.md", "utf8");
const entry = `## ${next}\n\n${lines.map((l) => "- " + l).join("\n")}\n\n`;
fs.writeFileSync("CHANGELOG.md", log.replace(/^# Changelog\s*\n+/, `# Changelog\n\n${entry}`));

const run = (cmd) => execSync(cmd, { stdio: "inherit", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
run("npm test");
run("npm run build");
run("git add -A");
run(`git commit -m "SecondBrain ${next}"`);
run(`git tag v${next}`);
run("git push origin main");
run(`git push origin v${next}`);
console.log(`\nReleased v${next}. GitHub is building it; installed copies will offer it on their next check.`);
