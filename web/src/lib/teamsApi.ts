/**
 * Typed client for `/v1/teams` and team automations. A team's members view and
 * run its automations; each automation's owner, and the members it lets edit,
 * change it.
 */

import { authenticatedFetch } from "./identity";
import {
  ScheduledTaskApiError,
  taskFromWire,
  type ScheduledTask,
  type ScheduledTaskWire,
} from "./scheduledTasksApi";

export type TeamRole = "owner" | "member";

export interface Team {
  id: string;
  name: string;
  description: string | null;
  createdBy: string;
  createdAt: number;
  /** The caller's role in the team. */
  role: TeamRole;
}

export interface TeamSummary extends Team {
  memberCount: number;
  automationCount: number;
}

export interface TeamMember {
  userId: string;
  displayName: string;
  role: TeamRole;
}

export interface TeamDetail extends Team {
  members: TeamMember[];
}

export interface AutomationEditor {
  userId: string;
  displayName: string;
}

export interface AutomationEditors {
  teamId: string;
  /** Whether the caller (the automation's owner) may change the list. */
  canManage: boolean;
  editors: AutomationEditor[];
}

interface TeamWire {
  id: string;
  name: string;
  description: string | null;
  created_by: string;
  created_at: number;
  role: TeamRole;
  member_count?: number;
  automation_count?: number;
}

interface TeamMemberWire {
  user_id: string;
  display_name: string;
  role: TeamRole;
}

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    let code: string | null = null;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      if (body.error?.message) message = body.error.message;
      if (body.error?.code) code = body.error.code;
    } catch {
      // Keep the status line for a non-JSON body.
    }
    throw new ScheduledTaskApiError(message, res.status, code);
  }
  return (await res.json()) as T;
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return body === undefined
    ? { method }
    : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function teamFromWire(wire: TeamWire): Team {
  return {
    id: wire.id,
    name: wire.name,
    description: wire.description,
    createdBy: wire.created_by,
    createdAt: wire.created_at,
    role: wire.role,
  };
}

function membersFromWire(members: TeamMemberWire[]): TeamMember[] {
  return members.map((member) => ({
    userId: member.user_id,
    displayName: member.display_name,
    role: member.role,
  }));
}

function teamPath(teamId: string): string {
  return `/v1/teams/${encodeURIComponent(teamId)}`;
}

/** The teams the caller belongs to. */
export async function listTeams(): Promise<TeamSummary[]> {
  const body = await readJson<{ teams: TeamWire[] }>(await authenticatedFetch("/v1/teams"));
  return body.teams.map((wire) => ({
    ...teamFromWire(wire),
    memberCount: wire.member_count ?? 0,
    automationCount: wire.automation_count ?? 0,
  }));
}

export async function createTeam(input: { name: string; description?: string }): Promise<Team> {
  const wire = await readJson<TeamWire>(
    await authenticatedFetch("/v1/teams", jsonInit("POST", input)),
  );
  return teamFromWire(wire);
}

export async function getTeam(teamId: string): Promise<TeamDetail> {
  const wire = await readJson<TeamWire & { members: TeamMemberWire[] }>(
    await authenticatedFetch(teamPath(teamId)),
  );
  return { ...teamFromWire(wire), members: membersFromWire(wire.members) };
}

export async function deleteTeam(teamId: string): Promise<void> {
  const res = await authenticatedFetch(teamPath(teamId), jsonInit("DELETE"));
  if (!res.ok) await readJson(res);
}

export async function addTeamMember(teamId: string, userId: string): Promise<TeamMember[]> {
  const body = await readJson<{ members: TeamMemberWire[] }>(
    await authenticatedFetch(`${teamPath(teamId)}/members`, jsonInit("POST", { user_id: userId })),
  );
  return membersFromWire(body.members);
}

export async function removeTeamMember(teamId: string, userId: string): Promise<TeamMember[]> {
  const body = await readJson<{ members: TeamMemberWire[] }>(
    await authenticatedFetch(
      `${teamPath(teamId)}/members/${encodeURIComponent(userId)}`,
      jsonInit("DELETE"),
    ),
  );
  return membersFromWire(body.members);
}

/** The automations filed under a team, each with the caller's role on it. */
export async function listTeamAutomations(teamId: string): Promise<ScheduledTask[]> {
  const body = await readJson<{ scheduled_tasks: ScheduledTaskWire[] }>(
    await authenticatedFetch(`${teamPath(teamId)}/automations`),
  );
  return body.scheduled_tasks.map(taskFromWire);
}

interface EditorsWire {
  team_id: string;
  can_manage: boolean;
  editors: { user_id: string; display_name: string }[];
}

function editorsFromWire(wire: EditorsWire): AutomationEditors {
  return {
    teamId: wire.team_id,
    canManage: wire.can_manage,
    editors: wire.editors.map((editor) => ({
      userId: editor.user_id,
      displayName: editor.display_name,
    })),
  };
}

function editorsPath(taskId: string, userId?: string): string {
  const base = `/v1/scheduled-tasks/${encodeURIComponent(taskId)}/editors`;
  return userId === undefined ? base : `${base}/${encodeURIComponent(userId)}`;
}

export async function listAutomationEditors(taskId: string): Promise<AutomationEditors> {
  return editorsFromWire(
    await readJson<EditorsWire>(await authenticatedFetch(editorsPath(taskId))),
  );
}

export async function grantAutomationEdit(
  taskId: string,
  userId: string,
): Promise<AutomationEditors> {
  return editorsFromWire(
    await readJson<EditorsWire>(
      await authenticatedFetch(editorsPath(taskId, userId), jsonInit("PUT")),
    ),
  );
}

export async function revokeAutomationEdit(
  taskId: string,
  userId: string,
): Promise<AutomationEditors> {
  return editorsFromWire(
    await readJson<EditorsWire>(
      await authenticatedFetch(editorsPath(taskId, userId), jsonInit("DELETE")),
    ),
  );
}
