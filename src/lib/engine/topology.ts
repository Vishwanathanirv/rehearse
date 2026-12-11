/**
 * Boxes and arrows, read the way a reviewer reads them: where does one box failing stop the whole
 * thing? Plain graph reachability, so every finding can be checked by hand.
 */
export type Kind = "client" | "lb" | "app" | "db" | "replica" | "cache" | "queue" | "worker" | "external";
export const KINDS: { kind: Kind; label: string }[] = [
  { kind: "client", label: "Client" },
  { kind: "lb", label: "Load balancer" },
  { kind: "app", label: "App server" },
  { kind: "db", label: "Database" },
  { kind: "replica", label: "Replica" },
  { kind: "cache", label: "Cache" },
  { kind: "queue", label: "Queue" },
  { kind: "worker", label: "Worker" },
  { kind: "external", label: "Outside service" },
];
export type Node = { id: string; kind: Kind; x: number; y: number };
export type Edge = { from: string; to: string };
export type Graph = { nodes: Node[]; edges: Edge[] };
export type Finding = { node?: string; severity: "high" | "medium"; ask: string };

const label = (k: Kind) => KINDS.find((x) => x.kind === k)!.label.toLowerCase();

/** Everything reachable from `from`, following arrows, without passing through `skip`. */
function reach(g: Graph, from: string[], skip?: string): Set<string> {
  const seen = new Set<string>();
  const stack = from.filter((f) => f !== skip);
  while (stack.length) {
    const n = stack.pop()!;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const e of g.edges) if (e.from === n && e.to !== skip && !seen.has(e.to)) stack.push(e.to);
  }
  return seen;
}

export function review(g: Graph): Finding[] {
  const out: Finding[] = [];
  const clients = g.nodes.filter((n) => n.kind === "client").map((n) => n.id);
  const dbs = g.nodes.filter((n) => n.kind === "db");
  if (!g.nodes.length) return out;
  if (!clients.length) return [{ severity: "medium", ask: "Where do requests come from? Add a client." }];
  if (!dbs.length) return [{ severity: "medium", ask: "Where does the data live? Add a database." }];

  const base = reach(g, clients);
  for (const d of dbs) if (!base.has(d.id)) out.push({ node: d.id, severity: "high", ask: "Nothing connects a client to this database. How does a request reach it?" });

  // A box is a single point of failure when taking it away cuts a client off from a database.
  for (const n of g.nodes) {
    if (n.kind === "client" || n.kind === "replica") continue;
    const after = reach(g, clients, n.id);
    const cut = dbs.filter((d) => d.id !== n.id && base.has(d.id) && !after.has(d.id));
    if (n.kind === "db") {
      const copy = g.edges.some((e) => e.from === n.id && g.nodes.find((x) => x.id === e.to)?.kind === "replica");
      if (!copy && dbs.length === 1) out.push({ node: n.id, severity: "high", ask: "You have one database and no replica or failover. What happens when it goes down?" });
    } else if (cut.length) {
      const same = g.nodes.filter((x) => x.kind === n.kind).length;
      out.push({ node: n.id, severity: "high", ask: same > 1 ? `Every path to the database goes through this ${label(n.kind)}, even though you drew ${same}. Are they really in parallel?` : `This ${label(n.kind)} is on every path to the database and there is only one. What happens when it goes down?` });
    }
  }
  for (const q of g.nodes.filter((n) => n.kind === "queue")) {
    if (!g.edges.some((e) => e.from === q.id && g.nodes.find((x) => x.id === e.to)?.kind === "worker")) out.push({ node: q.id, severity: "medium", ask: "Nothing reads from this queue. Who consumes the messages, and what if they fall behind?" });
  }
  for (const r of g.nodes.filter((n) => n.kind === "replica")) {
    if (!g.edges.some((e) => e.to === r.id && g.nodes.find((x) => x.id === e.from)?.kind === "db")) out.push({ node: r.id, severity: "medium", ask: "This replica is not fed by a database. How does it stay current?" });
  }
  return out;
}
