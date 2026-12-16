export type Op = { type: "eq" | "add" | "del"; text: string };
/** Line diff using Myers' algorithm. Lines keep no line endings. */
export function diffLines(a: string, b: string): Op[] {
  const x = a === "" ? [] : a.split(/\r?\n/),
    y = b === "" ? [] : b.split(/\r?\n/);
  const n = x.length,
    m = y.length,
    max = n + m;
  const v = new Map<number, number>([[1, 0]]);
  const trace: Map<number, number>[] = [];
  outer: for (let d = 0; d <= max; d++) {
    trace.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let i =
        k === -d || (k !== d && (v.get(k - 1) ?? -1) < (v.get(k + 1) ?? -1))
          ? (v.get(k + 1) ?? 0)
          : (v.get(k - 1) ?? 0) + 1;
      let j = i - k;
      while (i < n && j < m && x[i] === y[j]) {
        i++;
        j++;
      }
      v.set(k, i);
      if (i >= n && j >= m) break outer;
    }
  }
  const ops: Op[] = [];
  let i = n,
    j = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const vd = trace[d],
      k = i - j;
    const prevK =
      k === -d || (k !== d && (vd.get(k - 1) ?? -1) < (vd.get(k + 1) ?? -1)) ? k + 1 : k - 1;
    const pi = vd.get(prevK) ?? 0,
      pj = pi - prevK;
    while (i > pi && j > pj) ops.push({ type: "eq", text: x[--i] }) && j--;
    if (d > 0) {
      if (i === pi) ops.push({ type: "add", text: y[--j] });
      else ops.push({ type: "del", text: x[--i] });
    }
  }
  return ops.reverse();
}
export function counts(ops: Op[]) {
  let add = 0,
    del = 0;
  for (const o of ops) if (o.type === "add") add++;
    else if (o.type === "del") del++;
  return { add, del };
}
/** Keeps changed lines with a little context and marks the gaps. */
export function hunks(ops: Op[], context = 2): (Op | { type: "gap"; text: string })[] {
  const keep = ops.map(() => false);
  ops.forEach((o, i) => {
    if (o.type === "eq") return;
    for (let k = Math.max(0, i - context); k <= Math.min(ops.length - 1, i + context); k++) keep[k] = true;
  });
  const out: (Op | { type: "gap"; text: string })[] = [];
  let skipped = 0;
  ops.forEach((o, i) => {
    if (keep[i]) {
      if (skipped) out.push({ type: "gap", text: skipped + " unchanged lines" });
      skipped = 0;
      out.push(o);
    } else skipped++;
  });
  if (skipped && out.length) out.push({ type: "gap", text: skipped + " unchanged lines" });
  return out;
}
