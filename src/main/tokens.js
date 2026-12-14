"use strict";
// Token accounting. SecondBrain's job is to make AI use fewer tokens on your notes, so every agent answer is measured:
//   served = tokens SecondBrain returned
//   naive  = tokens the agent would have spent opening the matching files whole
// "saved" = naive - served. Both are estimates (about 4 characters per token), shown honestly as such.
const fs = require("fs");

const est = (s) => Math.ceil(String(s).length / 4);
const blank = () => ({ calls: 0, served: 0, naive: 0 });

class Stats {
  constructor(file) {
    this.file = file; this.timer = 0;
    this.d = { total: blank(), byAgent: {}, byDay: {}, since: Date.now() };
    try { this.d = Object.assign(this.d, JSON.parse(fs.readFileSync(file, "utf8"))); } catch { /* first run */ }
  }
  record({ who = "Agent", served, naive }) {
    naive = Math.max(naive || 0, served);
    const day = new Date().toISOString().slice(0, 10);
    const a = (this.d.byAgent[who] = this.d.byAgent[who] || blank());
    const t = (this.d.byDay[day] = this.d.byDay[day] || blank());
    for (const o of [this.d.total, a, t]) { o.calls++; o.served += served; o.naive += naive; }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { try { fs.writeFileSync(this.file, JSON.stringify(this.d)); } catch { /* ignore */ } }, 1500);
    return { served, naive, saved: naive - served };
  }
  snapshot() {
    const day = new Date().toISOString().slice(0, 10);
    const sum = (o) => ({ calls: o.calls, served: o.served, naive: o.naive, saved: o.naive - o.served });
    return { total: sum(this.d.total), today: sum(this.d.byDay[day] || blank()), byAgent: Object.fromEntries(Object.entries(this.d.byAgent).map(([k, v]) => [k, sum(v)])), since: this.d.since };
  }
  reset() { this.d = { total: blank(), byAgent: {}, byDay: {}, since: Date.now() }; try { fs.writeFileSync(this.file, JSON.stringify(this.d)); } catch { /* ignore */ } }
}

module.exports = { Stats, est };
