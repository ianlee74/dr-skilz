export const RELEASES_URL =
  "https://api.github.com/repos/ianlee74/dr-skilz/releases?per_page=30";
export const RELEASES_PAGE = "https://github.com/ianlee74/dr-skilz/releases";

export type Release = {
  tag_name?: string;
  body?: string | null;
  draft?: boolean;
  prerelease?: boolean;
};
type V = [number, number, number];

export function parseVersion(tag: unknown): V | null {
  if (typeof tag !== "string") return null;
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
  return m ? [+m[1], +m[2], +m[3]] : null;
}

export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a),
    y = parseVersion(b);
  if (!x || !y) throw Error("Invalid version");
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

export function decide(
  last: string | null,
  current: string,
  hadSession: boolean,
): { show: boolean; after: string | null } {
  if (!parseVersion(current)) return { show: false, after: null };
  if (!last || !parseVersion(last))
    return hadSession
      ? { show: true, after: null }
      : { show: false, after: null };
  if (compareVersions(current, last) > 0) return { show: true, after: last };
  return { show: false, after: null };
}

export function pick(
  releases: Release[],
  after: string | null,
  current: string,
  cap = 10,
) {
  const all = (Array.isArray(releases) ? releases : [])
    .filter((r) => r && !r.draft && !r.prerelease && parseVersion(r.tag_name))
    .map((r) => ({
      version: parseVersion(r.tag_name)!.join("."),
      body: r.body || "",
    }))
    .filter((r) =>
      after === null
        ? compareVersions(r.version, current) === 0
        : compareVersions(r.version, after) > 0 &&
          compareVersions(r.version, current) <= 0,
    )
    .sort((a, b) => compareVersions(b.version, a.version));
  return { list: all.slice(0, cap), more: all.length > cap };
}

function body(text: string): string {
  let fence: string | null = null;
  const out: string[] = [];
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      out.push(line);
      continue;
    }
    if (fence) out.push(line);
    else if (/^\s*\*{0,2}Full Changelog\*{0,2}\s*:/i.test(line)) continue;
    else if (/^ {0,3}#{1,5}(\s|$)/.test(line))
      out.push(line.replace(/^( {0,3})#/, "$1##"));
    else out.push(line);
  }
  return out.join("\n").trim() || "No notes for this release.";
}

export function compose(
  current: string,
  list: { version: string; body: string }[],
  more: boolean,
): string {
  const parts = ["# What's New in Dr Skilz " + current];
  for (const r of list) parts.push("## Dr Skilz " + r.version + "\n\n" + body(r.body));
  parts.push(
    more
      ? "Older releases are not shown.\n\n[All releases on GitHub](" +
          RELEASES_PAGE +
          ")"
      : "[All releases on GitHub](" + RELEASES_PAGE + ")",
  );
  return parts.join("\n\n") + "\n";
}
