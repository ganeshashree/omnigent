// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ScheduledTaskViewerRole } from "@/lib/scheduledTasksApi";

import {
  automationOwnerLine,
  canEditAutomation,
  canRunAutomation,
  editReason,
  isSharedWithViewer,
  OWNER_MACHINE_REASON,
  TEAM_EDITOR_REASONS,
} from "./ownerOnlyActions";

describe("automation roles", () => {
  it.each<[ScheduledTaskViewerRole, boolean, boolean, boolean]>([
    // role, shared with viewer, can run, can edit
    ["owner", false, true, true],
    ["editor", true, true, true],
    ["runner", true, true, false],
    ["viewer", true, false, false],
  ])("%s", (viewerRole, shared, run, edit) => {
    const task = { viewerRole, executionTarget: "managed_sandbox" as const };
    expect([isSharedWithViewer(task), canRunAutomation(task), canEditAutomation(task)]).toEqual([
      shared,
      run,
      edit,
    ]);
  });

  it("keeps a team automation on its owner's machine to its owner", () => {
    const onHost = { executionTarget: "connected_host" as const };
    expect(canRunAutomation({ ...onHost, viewerRole: "owner" })).toBe(true);
    expect(canRunAutomation({ ...onHost, viewerRole: "runner" })).toBe(false);
    expect(canEditAutomation({ ...onHost, viewerRole: "editor" })).toBe(false);
    expect(editReason({ ...onHost, viewerRole: "editor" }, "edit")).toBe(OWNER_MACHINE_REASON);
    expect(editReason({ viewerRole: "runner", executionTarget: "managed_sandbox" }, "edit")).toBe(
      TEAM_EDITOR_REASONS.edit,
    );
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
