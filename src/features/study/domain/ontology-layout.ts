/**
 * Where the nodes of an ontology go on the graph view (#/ontology, docs/GLOSSARY.md): rings around the root by distance
 * (breadth first over the relations, both ways), then a few hundred steps of a force layout — every pair pushes apart, every
 * relation pulls its two ends together, a weak pull to the centre keeps the pieces in view. Deterministic for one random
 * source; pure.
 */
export interface LayoutNode {
  readonly id: string;
  x: number;
  y: number;
  /** distance from the root (rings) */
  depth: number;
}

export function layoutGraph(
  ids: readonly string[],
  edges: readonly (readonly [string, string])[],
  o: { readonly root?: string; readonly rnd: () => number; readonly steps?: number; readonly size?: number },
): Map<string, LayoutNode> {
  const size = o.size ?? 1000;
  const adj = new Map<string, string[]>(ids.map(id => [id, []]));
  for (const [a, b] of edges) {
    adj.get(a)?.push(b);
    adj.get(b)?.push(a);
  }
  // the root: the given one, else the best connected
  const root = o.root && adj.has(o.root) ? o.root : [...adj.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  const depth = new Map<string, number>();
  const queue: string[] = root ? [root] : [];
  if (root) depth.set(root, 0);
  while (queue.length) {
    const x = queue.shift() as string;
    for (const y of adj.get(x) ?? [])
      if (!depth.has(y)) {
        depth.set(y, (depth.get(x) ?? 0) + 1);
        queue.push(y);
      }
  }
  const maxD = Math.max(1, ...depth.values());
  for (const id of ids) if (!depth.has(id)) depth.set(id, maxD + 1);
  const rings = new Map<number, string[]>();
  for (const id of ids) rings.set(depth.get(id) ?? 0, [...(rings.get(depth.get(id) ?? 0) ?? []), id]);
  const out = new Map<string, LayoutNode>();
  const step = size / 2 / (maxD + 2);
  for (const [d, ring] of rings)
    ring.forEach((id, i) => {
      const a = (i / ring.length) * Math.PI * 2 + o.rnd() * 0.3;
      out.set(id, { id, depth: d, x: Math.cos(a) * d * step, y: Math.sin(a) * d * step });
    });
  const nodes = [...out.values()];
  const n = nodes.length;
  if (n < 2) return out;
  const k = Math.sqrt((size * size) / n) * 0.55;
  let temp = size / 10;
  const steps = o.steps ?? (n > 200 ? 120 : 260);
  const E = edges.flatMap(([a, b]) => {
    const p = out.get(a),
      q = out.get(b);
    return p && q && p !== q ? [[p, q] as const] : [];
  });
  for (let it = 0; it < steps; it++) {
    const dx = new Float64Array(n),
      dy = new Float64Array(n);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const p = nodes[i] as LayoutNode,
          q = nodes[j] as LayoutNode;
        let vx = p.x - q.x,
          vy = p.y - q.y;
        let d2 = vx * vx + vy * vy;
        if (d2 < 0.01) {
          vx = o.rnd() - 0.5;
          vy = o.rnd() - 0.5;
          d2 = 0.25;
        }
        const f = (k * k) / d2;
        dx[i] = (dx[i] ?? 0) + vx * f;
        dy[i] = (dy[i] ?? 0) + vy * f;
        dx[j] = (dx[j] ?? 0) - vx * f;
        dy[j] = (dy[j] ?? 0) - vy * f;
      }
    const at = new Map(nodes.map((p, i) => [p, i]));
    for (const [p, q] of E) {
      const vx = p.x - q.x,
        vy = p.y - q.y;
      const d = Math.sqrt(vx * vx + vy * vy) || 0.01;
      const f = d / k;
      const i = at.get(p) ?? 0,
        j = at.get(q) ?? 0;
      dx[i] = (dx[i] ?? 0) - vx * f;
      dy[i] = (dy[i] ?? 0) - vy * f;
      dx[j] = (dx[j] ?? 0) + vx * f;
      dy[j] = (dy[j] ?? 0) + vy * f;
    }
    nodes.forEach((p, i) => {
      const gx = (dx[i] ?? 0) - p.x * 0.05,
        gy = (dy[i] ?? 0) - p.y * 0.05;
      const d = Math.sqrt(gx * gx + gy * gy) || 1;
      p.x += (gx / d) * Math.min(d, temp);
      p.y += (gy / d) * Math.min(d, temp);
    });
    temp *= 0.985;
  }
  return out;
}

/** the nodes within `radius` relations of one node (both ways) */
export function neighbourhood(id: string, edges: readonly (readonly [string, string])[], radius: number): Set<string> {
  const seen = new Set([id]);
  let front = [id];
  for (let r = 0; r < radius; r++) {
    const next: string[] = [];
    for (const [a, b] of edges) {
      if (front.includes(a) && !seen.has(b)) {
        seen.add(b);
        next.push(b);
      }
      if (front.includes(b) && !seen.has(a)) {
        seen.add(a);
        next.push(a);
      }
    }
    front = next;
  }
  return seen;
}
