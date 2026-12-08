// React Query hooks for teams, their members, team automations and editors.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useServerInfo } from "@/lib/CapabilitiesContext";
import {
  addTeamMember,
  createTeam,
  deleteTeam,
  getTeam,
  grantAutomationEdit,
  listAutomationEditors,
  listTeamAutomations,
  listTeams,
  removeTeamMember,
  revokeAutomationEdit,
} from "@/lib/teamsApi";

export const TEAMS_KEY = ["teams"] as const;

const teamKey = (teamId: string) => [...TEAMS_KEY, "team", teamId] as const;
const teamAutomationsKey = (teamId: string) => [...TEAMS_KEY, "automations", teamId] as const;
const editorsKey = (taskId: string) => [...TEAMS_KEY, "editors", taskId] as const;

/** Whether this server offers teams. */
export function useTeamsEnabled(): boolean {
  const info = useServerInfo();
  return info !== "loading" && info.teams === true && !info.single_user;
}

export function useTeams() {
  const enabled = useTeamsEnabled();
  return useQuery({ queryKey: [...TEAMS_KEY, "list"], queryFn: listTeams, enabled });
}

export function useTeam(teamId: string) {
  return useQuery({ queryKey: teamKey(teamId), queryFn: () => getTeam(teamId) });
}

export function useTeamAutomations(teamId: string) {
  return useQuery({
    queryKey: teamAutomationsKey(teamId),
    queryFn: () => listTeamAutomations(teamId),
    // Picks up runs started by teammates.
    refetchInterval: 15_000,
  });
}

export function useAutomationEditors(taskId: string | null) {
  return useQuery({
    queryKey: editorsKey(taskId ?? ""),
    queryFn: () => listAutomationEditors(taskId ?? ""),
    enabled: taskId !== null,
  });
}

function useInvalidateTeams() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: TEAMS_KEY });
}

export function useCreateTeam() {
  const invalidate = useInvalidateTeams();
  return useMutation({ mutationFn: createTeam, onSuccess: invalidate });
}

export function useDeleteTeam() {
  const invalidate = useInvalidateTeams();
  return useMutation({ mutationFn: deleteTeam, onSuccess: invalidate });
}

export function useAddTeamMember(teamId: string) {
  const invalidate = useInvalidateTeams();
  return useMutation({
    mutationFn: (userId: string) => addTeamMember(teamId, userId),
    onSuccess: invalidate,
  });
}

export function useRemoveTeamMember(teamId: string) {
  const invalidate = useInvalidateTeams();
  return useMutation({
    mutationFn: (userId: string) => removeTeamMember(teamId, userId),
    onSuccess: invalidate,
  });
}

export function useSetAutomationEditor(taskId: string) {
  const invalidate = useInvalidateTeams();
  return useMutation({
    mutationFn: ({ userId, canEdit }: { userId: string; canEdit: boolean }) =>
      canEdit ? grantAutomationEdit(taskId, userId) : revokeAutomationEdit(taskId, userId),
    onSuccess: invalidate,
  });
}
