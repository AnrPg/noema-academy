/**
 * Comparing two trees of a rule (plan U1-GRAD, docs/adr/101): its draft and a version, or two versions ("compare with
 * last year"). Nodes are paired by their key; a change is a node added, removed, changed in its own fields, or moved
 * to another parent (a sibling put before it moves no node). Pure.
 */
import { isGroup, type RuleNode } from '../../../../contracts/graduation.ts';
import { canonical } from './tree.ts';

export type TreeChange =
  | { readonly change: 'added'; readonly id: string; readonly parent: string | null; readonly node: RuleNode }
  | { readonly change: 'removed'; readonly id: string; readonly parent: string | null; readonly node: RuleNode }
  | { readonly change: 'changed'; readonly id: string; readonly before: RuleNode; readonly after: RuleNode }
  | {
      readonly change: 'moved';
      readonly id: string;
      readonly from: { readonly parent: string | null; readonly index: number };
      readonly to: { readonly parent: string | null; readonly index: number };
    };

interface Placed {
  readonly node: RuleNode;
  readonly parent: string | null;
  readonly index: number;
}

function place(t: RuleNode): Map<string, Placed> {
  const out = new Map<string, Placed>();
  const walk = (n: RuleNode, parent: string | null, index: number): void => {
    out.set(n.id, { node: n, parent, index });
    if (isGroup(n))
      n.children.forEach((c, i) => {
        walk(c, n.id, i);
      });
  };
  walk(t, null, 0);
  return out;
}

/** A node without its children (a group's own fields). */
export const own = (n: RuleNode): RuleNode => (isGroup(n) ? { ...n, children: [] } : n);

/** What changed from `a` to `b`: in the order of `b`'s nodes, then the nodes removed in `a`'s order. */
export function compareTrees(a: RuleNode, b: RuleNode): TreeChange[] {
  const pa = place(a);
  const pb = place(b);
  const out: TreeChange[] = [];
  for (const [id, y] of pb) {
    const x = pa.get(id);
    if (!x) {
      out.push({ change: 'added', id, parent: y.parent, node: own(y.node) });
      continue;
    }
    if (canonical(own(x.node)) !== canonical(own(y.node))) out.push({ change: 'changed', id, before: own(x.node), after: own(y.node) });
    if (x.parent !== y.parent)
      out.push({ change: 'moved', id, from: { parent: x.parent, index: x.index }, to: { parent: y.parent, index: y.index } });
  }
  for (const [id, x] of pa) if (!pb.has(id)) out.push({ change: 'removed', id, parent: x.parent, node: own(x.node) });
  return out;
}
