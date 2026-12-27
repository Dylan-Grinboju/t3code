import { compareSemverVersions } from "./semver.ts";

export function parseForkReleaseTag(tag: string) {
  const match = /^v(\d+\.\d+\.\d+)\+sidebar\.(\d+)$/.exec(tag);
  if (!match) return null;
  return { version: match[1]!, revision: Number(match[2]) };
}

// Semver ignores build metadata. The fork increments its revision within each upstream release.
export function isNewerForkRelease(tag: string, than: string) {
  const candidate = parseForkReleaseTag(tag);
  const current = parseForkReleaseTag(than);
  if (!candidate || !current) return false;
  const order = compareSemverVersions(candidate.version, current.version);
  return order > 0 || (order === 0 && candidate.revision > current.revision);
}
