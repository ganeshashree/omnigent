// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ScheduledTaskViewerRole } from "@/lib/scheduledTasksApi";

import {
  automationOwnerLine,
  canEditAutomation,
  canRunAutomation,
  isSharedWithViewer,
} from "./ownerOnlyActions";

describe("automation roles", () => {
  it.each<[ScheduledTaskViewerRole, boolean, boolean, boolean]>([
    // role, shared with viewer, can run, can edit
    ["owner", false, true, true],
    ["editor", true, true, true],
    ["runner", true, true, false],
    ["viewer", true, false, false],
  ])("%s", (viewerRole, shared, run, edit) => {
    const task = { viewerRole };
    expect([isSharedWithViewer(task), canRunAutomation(task), canEditAutomation(task)]).toEqual([
      shared,
      run,
      edit,
    ]);
  });

  it("names the owner by role", () => {
    const owner = { ownerDisplayName: "Alice", ownerUserId: "alice@example.com" };
    expect(automationOwnerLine({ ...owner, viewerRole: "viewer" })).toBe("Shared by Alice");
    expect(automationOwnerLine({ ...owner, viewerRole: "runner" })).toBe(
      "Team automation by Alice",
    );
    expect(automationOwnerLine({ ...owner, viewerRole: "editor" })).toBe(
      "Team automation by Alice · You can edit",
    );
  });
});
