import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";

import {
  buildSidebarProjectPickerEntries,
  buildSidebarProjectSnapshots,
} from "../sidebarProjectGrouping";
import { cycleNewThreadEnvironment, isNewThreadEnvironmentShown } from "./newThreadEnvironments";

const local = EnvironmentId.make("local");
const mac = EnvironmentId.make("mac");

const member = (environmentId: EnvironmentId, name: string, archivedAt: string | null = null) => ({
  id: ProjectId.make(name),
  environmentId,
  title: name,
  workspaceRoot: "/" + name,
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  archivedAt,
  repositoryIdentity: name.startsWith("repo@")
    ? {
        canonicalKey: "github.com/example/repo",
        locator: {
          source: "git-remote" as const,
          remoteName: "origin",
          remoteUrl: "https://github.com/example/repo.git",
        },
      }
    : null,
});

const groups = buildSidebarProjectSnapshots({
  projects: [
    member(local, "t3code"),
    member(mac, "scratch"),
    member(mac, "repo@mac"),
    member(local, "repo@archived", "2026-01-02T00:00:00.000Z"),
    member(local, "repo@local"),
  ],
  settings: { sidebarProjectGroupingMode: "repository", sidebarProjectGroupingOverrides: {} },
  primaryEnvironmentId: mac,
  resolveEnvironmentLabel: () => null,
});

describe("new thread machine scope", () => {
  it.each([
    {
      name: "hides a machine until the user searches",
      scope: { viewing: null, hidden: new Set([mac]), searching: false },
      expected: ["t3code", "repo@local"],
    },
    {
      name: "brings hidden machines back while searching",
      scope: { viewing: null, hidden: new Set([mac]), searching: true },
      expected: ["t3code", "scratch", "repo@mac"],
    },
    {
      name: "shows only the viewed machine, hidden or not, even while searching",
      scope: { viewing: mac, hidden: new Set([mac]), searching: true },
      expected: ["scratch", "repo@mac"],
    },
    {
      name: "retargets a shared project at the viewed machine's copy",
      scope: { viewing: local, hidden: new Set<string>(), searching: false },
      expected: ["t3code", "repo@local"],
    },
  ])("$name", ({ scope, expected }) => {
    const entries = buildSidebarProjectPickerEntries({
      groups,
      preferredProjectRef: null,
      includeEnvironment: (id) => isNewThreadEnvironmentShown(id, scope),
    });
    expect(entries.map((entry) => entry.targetProject.id)).toEqual(expected);
  });
});

describe("cycleNewThreadEnvironment", () => {
  it("steps from all machines through each and wraps both ways", () => {
    const order = [local, mac];
    expect(cycleNewThreadEnvironment(null, order, 1)).toBe(local);
    expect(cycleNewThreadEnvironment(local, order, 1)).toBe(mac);
    expect(cycleNewThreadEnvironment(mac, order, 1)).toBeNull();
    expect(cycleNewThreadEnvironment(null, order, -1)).toBe(mac);
    // A machine that disconnected mid-session falls back into the cycle.
    expect(cycleNewThreadEnvironment(EnvironmentId.make("gone"), order, 1)).toBe(local);
  });
});
