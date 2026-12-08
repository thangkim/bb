import path from "node:path";

export interface CandidateInput {
  path: string;
  workspaceRoot: string;
  home: string;
  searchRoots: readonly string[];
}

export interface Candidate {
  absolutePath: string;
  root: string;
  inWorkspace: boolean;
}

function isInside(root: string, target: string): boolean {
  const relative = path.posix.relative(root, target);
  return (
    relative === "" ||
    (relative !== ".." &&
      !relative.startsWith("../") &&
      !path.posix.isAbsolute(relative))
  );
}

export function candidatePaths(input: CandidateInput): Candidate[] {
  const raw = input.path.trim();
  if (raw === "") return [];
  const roots = [
    { root: path.posix.normalize(input.workspaceRoot), inWorkspace: true },
    ...input.searchRoots.map((root) => ({
      root: path.posix.normalize(root),
      inWorkspace: false,
    })),
  ];
  const isHome = raw === "~" || raw.startsWith("~/");
  if (isHome || path.posix.isAbsolute(raw)) {
    const absolutePath = path.posix.normalize(
      isHome ? path.posix.join(input.home, raw.slice(1)) : raw,
    );
    const containing = roots
      .filter(({ root }) => isInside(root, absolutePath))
      .sort((a, b) => b.root.length - a.root.length)[0];
    if (containing === undefined) return [];
    return [{ absolutePath, ...containing }];
  }
  const relative = raw.replace(/^(\.\/)+/u, "");
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  for (const { root, inWorkspace } of roots) {
    const absolutePath = path.posix.join(root, relative);
    if (!isInside(root, absolutePath) || seen.has(absolutePath)) continue;
    seen.add(absolutePath);
    candidates.push({ absolutePath, root, inWorkspace });
  }
  return candidates;
}

export interface Hit {
  absolutePath: string;
  root: string;
  inWorkspace: boolean;
  modifiedAtMs: number;
}

export function pickHit(hits: readonly Hit[]): {
  chosen: Hit;
  others: string[];
} | null {
  const workspaceHit = hits.find((hit) => hit.inWorkspace);
  const sorted = [...hits].sort((a, b) => b.modifiedAtMs - a.modifiedAtMs);
  const chosen = workspaceHit ?? sorted[0];
  if (chosen === undefined) return null;
  return {
    chosen,
    others: sorted
      .filter((hit) => hit.absolutePath !== chosen.absolutePath)
      .map((hit) => hit.absolutePath),
  };
}
