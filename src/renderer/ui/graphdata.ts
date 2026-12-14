// Pure data for the 3D brain and the dashboard graphs.

export interface GNode {
  path: string;
  title: string;
  group: number;
  deg: number;
  mtime: number;
}

export interface GroupInfo {
  name: string;
  color: string;
  count: number;
}

export interface GraphData {
  nodes: GNode[];
  edges: [number, number][];
  groups: GroupInfo[];
  adj: number[][];
  byPath: Map<string, number>;
}

export const PALETTE = [
  "#3dff9a", "#4aa8ff", "#e9a04b", "#ff8f6b", "#35e6e6", "#7fd1b9",
  "#ff7a4a", "#b6ff4a", "#c7d96a", "#ff4a6e", "#4affd6",
];
export const OTHER_COLOR = "#6f7fa6";

/** Group key for a path: the top folder, or two levels for a folder that holds over a quarter of the notes. */
export function makeGroupKey(paths: string[]): (p: string) => string {
  const top = new Map<string, number>();
  for (const p of paths) {
    const s = p.split("/");
    const k = s.length > 1 ? s[0] : "(vault root)";
    top.set(k, (top.get(k) || 0) + 1);
  }
  const big = new Set([...top.entries()].filter(([, c]) => c / (paths.length || 1) > 0.25).map(([k]) => k));
  return (p: string) => {
    const s = p.split("/");
    const k0 = s.length > 1 ? s[0] : "(vault root)";
    return big.has(k0) && s.length > 2 ? `${s[0]}/${s[1]}` : k0;
  };
}

export function buildGraph(
  recs: { path: string; title: string; mtime: number }[],
  links: Record<string, Record<string, number>>
): GraphData {
  const n = recs.length;
  const keyOf = makeGroupKey(recs.map((r) => r.path));
  const counts = new Map<string, number>();
  for (const r of recs) { const k = keyOf(r.path); counts.set(k, (counts.get(k) || 0) + 1); }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const slot = new Map<string, number>();
  const groups: GroupInfo[] = [];
  ranked.slice(0, PALETTE.length).forEach(([name, count], i) => { slot.set(name, i); groups.push({ name, color: PALETTE[i], count }); });
  let otherCount = 0;
  for (const [name, c] of ranked.slice(PALETTE.length)) { slot.set(name, groups.length); otherCount += c; }
  if (otherCount) groups.push({ name: "other folders", color: OTHER_COLOR, count: otherCount });

  const nodes: GNode[] = recs.map((r) => ({ path: r.path, title: r.title, group: slot.get(keyOf(r.path)) ?? 0, deg: 0, mtime: r.mtime }));
  const byPath = new Map<string, number>();
  nodes.forEach((nd, i) => byPath.set(nd.path, i));

  const seen = new Set<number>();
  const edges: [number, number][] = [];
  for (const src of Object.keys(links)) {
    const a = byPath.get(src);
    if (a === undefined) continue;
    for (const dst of Object.keys(links[src])) {
      const b = byPath.get(dst);
      if (b === undefined || b === a) continue;
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const key = lo * n + hi;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push([lo, hi]);
    }
  }
  const adj: number[][] = nodes.map(() => []);
  for (const [a, b] of edges) { adj[a].push(b); adj[b].push(a); }
  nodes.forEach((nd, i) => { nd.deg = adj[i].length; });
  return { nodes, edges, groups, adj, byPath };
}
