// What a non-owner sees on an automation: whose it is, and why each action they
// may not take is disabled. Team members may also run it, and editors edit it.

import type { ScheduledTask } from "@/lib/scheduledTasksApi";

/** Tooltips for the actions only an automation's owner may take. */
export const OWNER_ONLY_REASONS = {
  runNow: "Only the automation's owner can run it.",
  edit: "Only the automation's owner can edit it.",
  share: "Only the automation's owner can share it.",
  clone: "Only the automation's owner can clone it.",
  pause: "Only the automation's owner can pause it.",
  resume: "Only the automation's owner can resume it.",
  delete: "Only the automation's owner can delete it.",
} as const;

/** Tooltips on a team automation for a member who may run but not edit it. */
export const TEAM_EDITOR_REASONS = {
  edit: "Only the automation's owner or its editors can edit it.",
  pause: "Only the automation's owner or its editors can pause it.",
  resume: "Only the automation's owner or its editors can resume it.",
} as const;

type RoleFields = Pick<ScheduledTask, "viewerRole">;
type TeamActionFields = RoleFields & Partial<Pick<ScheduledTask, "executionTarget">>;

/** Why a team member can't run or change a team automation on its owner's machine. */
export const OWNER_MACHINE_REASON =
  "This team automation runs on its owner's machine, so only its owner can run or change it.";

/** Teammates act only on team automations that run in a managed sandbox. */
function runsInSandbox(task: TeamActionFields): boolean {
  return task.executionTarget === "managed_sandbox";
}

/** Whether the viewer doesn't own this automation: it's shared with them or their team's. */
export function isSharedWithViewer(task: RoleFields): boolean {
  return (task.viewerRole ?? "owner") !== "owner";
}

/** Whether the viewer is a member of the automation's team, but not its owner. */
export function isTeamMemberRole(task: RoleFields): boolean {
  return task.viewerRole === "editor" || task.viewerRole === "runner";
}

/** Whether the viewer may run the automation now: its owner or a team member. */
export function canRunAutomation(task: TeamActionFields): boolean {
  return !isSharedWithViewer(task) || (isTeamMemberRole(task) && runsInSandbox(task));
}

/** Whether the viewer may edit, pause or resume it: its owner or a team editor. */
export function canEditAutomation(task: TeamActionFields): boolean {
  return !isSharedWithViewer(task) || (task.viewerRole === "editor" && runsInSandbox(task));
}

/** Why the viewer can't take an edit-like action, by role. */
export function editReason(
  task: TeamActionFields,
  action: keyof typeof TEAM_EDITOR_REASONS,
): string {
  if (!isTeamMemberRole(task)) return OWNER_ONLY_REASONS[action];
  return runsInSandbox(task) ? TEAM_EDITOR_REASONS[action] : OWNER_MACHINE_REASON;
}

/** The owner's name as the server gives it to a viewer, else their ID. */
export function automationOwnerName(
  task: Pick<ScheduledTask, "ownerDisplayName" | "ownerUserId">,
): string {
  return task.ownerDisplayName || task.ownerUserId || "another user";
}

/** The line under a non-owner's automation title: who shared or created it. */
export function automationOwnerLine(
  task: Pick<ScheduledTask, "ownerDisplayName" | "ownerUserId" | "viewerRole">,
): string {
  const owner = automationOwnerName(task);
  if (task.viewerRole === "editor") return `Team automation by ${owner} · You can edit`;
  if (task.viewerRole === "runner") return `Team automation by ${owner}`;
  return `Shared by ${owner}`;
}
