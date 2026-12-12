/**
 * A team's page (`/teams/:teamId`): its automations, which any member can view and
 * run, and its members. An automation's owner, and the members it lets edit, can
 * edit it; the owner chooses who those are under Edit access.
 */

import { type FormEvent, useState } from "react";
import {
  ArrowLeftIcon,
  EyeIcon,
  Loader2Icon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  TriangleAlertIcon,
  UserPlusIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";

import { PageScroll } from "@/components/PageScroll";
import { CreateScheduledTaskDialog } from "@/components/scheduled/CreateScheduledTaskDialog";
import {
  automationOwnerName,
  canEditAutomation,
  canRunAutomation,
} from "@/components/scheduled/ownerOnlyActions";
import { isTriggerPrompt } from "@/components/scheduled/triggerTemplates";
import { AutomationEditorsDialog } from "@/components/teams/AutomationEditorsDialog";
import { TeamAutomationEditDialog } from "@/components/teams/TeamAutomationEditDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { showToast } from "@/components/ui/toast";
import { useNow } from "@/hooks/useNow";
import { useRunScheduledTaskNow } from "@/hooks/useScheduledTasks";
import {
  useAddTeamMember,
  useDeleteTeam,
  useRemoveTeamMember,
  useTeam,
  useTeamAutomations,
} from "@/hooks/useTeams";
import { useViewerId } from "@/hooks/useViewerId";
import { Link, useNavigate, useParams } from "@/lib/routing";
import { describeSchedule, formatNextRunAt } from "@/lib/scheduleText";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import type { TeamMember } from "@/lib/teamsApi";

export function TeamDetailPage() {
  const { teamId = "" } = useParams<{ teamId: string }>();
  const team = useTeam(teamId);
  const automations = useTeamAutomations(teamId);
  const viewerId = useViewerId();
  const navigate = useNavigate();
  const deleteTeam = useDeleteTeam();
  const removeMember = useRemoveTeamMember(teamId);
  const [creating, setCreating] = useState(false);
  // The owner edits with the full form; an editor edits name, instructions and schedule.
  const [ownerEditing, setOwnerEditing] = useState<ScheduledTask | null>(null);
  const [editorEditing, setEditorEditing] = useState<ScheduledTask | null>(null);
  const [accessTask, setAccessTask] = useState<ScheduledTask | null>(null);

  if (team.isLoading) {
    return (
      <PageScroll contentClassName="px-4 md:px-6">
        <div className="flex items-center gap-2 py-12 text-ui text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Loading team…
        </div>
      </PageScroll>
    );
  }
  if (team.isError || !team.data) {
    return (
      <PageScroll contentClassName="px-4 md:px-6">
        <BackLink />
        <p className="mt-6 text-ui text-muted-foreground" data-testid="team-not-found">
          This team doesn’t exist, or you’re not a member.
        </p>
      </PageScroll>
    );
  }

  const detail = team.data;
  const isOwner = detail.role === "owner";
  const members = detail.members;

  const handleDeleteOrLeave = () => {
    if (isOwner) {
      if (!window.confirm(`Delete “${detail.name}”? Its automations stay with their owners.`)) {
        return;
      }
      deleteTeam.mutate(teamId, {
        onSuccess: () => navigate("/teams"),
        onError: (error) => showToast(`Couldn’t delete the team. ${error.message}`),
      });
    } else if (viewerId) {
      removeMember.mutate(viewerId, {
        onSuccess: () => navigate("/teams"),
        onError: (error) => showToast(`Couldn’t leave the team. ${error.message}`),
      });
    }
  };

  return (
    <PageScroll className="[scrollbar-gutter:stable]" contentClassName="px-4 md:px-6">
      <BackLink />
      <div className="mt-4 mb-6 flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="break-words text-2xl font-semibold" data-testid="team-detail-name">
            {detail.name}
          </h1>
          {detail.description && (
            <p className="text-ui text-muted-foreground">{detail.description}</p>
          )}
          <p className="text-sm text-muted-foreground">
            {isOwner ? "You own this team" : "You’re a member"} · Members can view and run every
            automation here
          </p>
        </div>
        <Button
          variant="outline"
          className="shrink-0"
          data-testid={isOwner ? "team-delete" : "team-leave"}
          disabled={deleteTeam.isPending || removeMember.isPending}
          onClick={handleDeleteOrLeave}
        >
          {isOwner ? "Delete team" : "Leave team"}
        </Button>
      </div>

      <section className="mb-8" data-testid="team-automations">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">Automations</h2>
          <Button
            size="sm"
            data-testid="team-new-automation"
            componentId="teams.automation.new"
            onClick={() => setCreating(true)}
          >
            <PlusIcon className="size-4" />
            New automation
          </Button>
        </div>
        {automations.isLoading ? (
          <div className="flex items-center gap-2 py-6 text-ui text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" />
            Loading automations…
          </div>
        ) : automations.isError ? (
          <p className="py-6 text-ui text-muted-foreground">
            Couldn’t load the team’s automations.
          </p>
        ) : (automations.data ?? []).length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-ui text-muted-foreground">
            No automations yet. Create one and everyone on the team can run it.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {(automations.data ?? []).map((task) => (
              <TeamAutomationRow
                key={task.id}
                task={task}
                onEdit={() =>
                  task.viewerRole === "owner" ? setOwnerEditing(task) : setEditorEditing(task)
                }
                onEditAccess={() => setAccessTask(task)}
              />
            ))}
          </ul>
        )}
      </section>

      <MembersSection teamId={teamId} members={members} isOwner={isOwner} viewerId={viewerId} />

      <CreateScheduledTaskDialog open={creating} onOpenChange={setCreating} teamId={teamId} />
      <CreateScheduledTaskDialog
        open={ownerEditing !== null}
        onOpenChange={(open) => !open && setOwnerEditing(null)}
        editingTask={ownerEditing}
      />
      <TeamAutomationEditDialog
        task={editorEditing}
        onOpenChange={(open) => !open && setEditorEditing(null)}
      />
      <AutomationEditorsDialog
        task={accessTask}
        members={members}
        onOpenChange={(open) => !open && setAccessTask(null)}
      />
    </PageScroll>
  );
}

function TeamAutomationRow({
  task,
  onEdit,
  onEditAccess,
}: {
  task: ScheduledTask;
  onEdit: () => void;
  onEditAccess: () => void;
}) {
  const now = useNow();
  const runNow = useRunScheduledTaskNow();
  const triggerMode = task.sessionMode === "continue" && isTriggerPrompt(task.prompt);
  const paused = task.state === "paused";
  const nextRun = formatNextRunAt(task.nextRunAt, now);
  const owner = task.viewerRole === "owner";
  const roleLabel = owner ? "Yours" : task.viewerRole === "editor" ? "You can edit" : "You can run";

  return (
    <li
      className="flex flex-col gap-2 rounded-lg border border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      data-testid="team-automation-row"
      data-role={task.viewerRole}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <Link
            to={`/tasks/${task.id}`}
            className="truncate text-[15px] font-semibold hover:underline"
          >
            {task.name}
          </Link>
          {task.lastRunStatus === "failed" && (
            <TriangleAlertIcon
              className="size-4 shrink-0 text-status-red"
              aria-label="Last run failed"
            />
          )}
          {paused && (
            <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              Paused
            </span>
          )}
        </span>
        <span className="truncate text-ui text-muted-foreground/80">
          {owner ? "By you" : `By ${automationOwnerName(task)}`} · {roleLabel} ·{" "}
          {triggerMode ? "Runs when new items match" : describeSchedule(task.rrule, task.timezone)}
          {!triggerMode && nextRun && ` · Next run ${nextRun}`}
          {task.lastRunStatus && ` · Last run ${task.lastRunStatus}`}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button asChild variant="ghost" size="sm" data-testid="team-automation-view">
          <Link to={`/tasks/${task.id}`}>
            <EyeIcon className="size-4" />
            View
          </Link>
        </Button>
        {!triggerMode && canRunAutomation(task) && (
          <Button
            variant="ghost"
            size="sm"
            data-testid="team-automation-run"
            componentId="teams.automation.run"
            disabled={runNow.isPending}
            onClick={() =>
              runNow.mutate(task.id, {
                onSuccess: () => showToast(`Started “${task.name}”.`),
                onError: (error) => showToast(`Couldn’t run “${task.name}”. ${error.message}`),
              })
            }
          >
            <PlayIcon className="size-4" />
            Run now
          </Button>
        )}
        {canEditAutomation(task) && (
          <Button
            variant="ghost"
            size="sm"
            data-testid="team-automation-edit"
            componentId="teams.automation.edit"
            onClick={onEdit}
          >
            <PencilIcon className="size-4" />
            Edit
          </Button>
        )}
        {owner && (
          <Button
            variant="ghost"
            size="sm"
            data-testid="team-automation-access"
            componentId="teams.automation.access"
            onClick={onEditAccess}
          >
            <UsersIcon className="size-4" />
            Edit access
          </Button>
        )}
      </div>
    </li>
  );
}

function MembersSection({
  teamId,
  members,
  isOwner,
  viewerId,
}: {
  teamId: string;
  members: TeamMember[];
  isOwner: boolean;
  viewerId: string | null;
}) {
  const addMember = useAddTeamMember(teamId);
  const removeMember = useRemoveTeamMember(teamId);
  const [userId, setUserId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = userId.trim();
    if (trimmed === "") return;
    setError(null);
    addMember.mutate(trimmed, {
      onSuccess: () => setUserId(""),
      onError: (cause) => setError(cause.message),
    });
  };

  return (
    <section data-testid="team-members">
      <h2 className="mb-2 text-sm font-medium text-muted-foreground">Members ({members.length})</h2>
      {isOwner && (
        <form className="mb-3 flex gap-2" onSubmit={submit}>
          <Input
            value={userId}
            onChange={(event) => setUserId(event.currentTarget.value)}
            placeholder="Add by email or username, e.g. bob@example.com"
            data-testid="team-add-member-input"
            componentId="teams.members.add.input"
          />
          <Button
            type="submit"
            variant="outline"
            disabled={userId.trim() === "" || addMember.isPending}
            data-testid="team-add-member"
            componentId="teams.members.add"
          >
            <UserPlusIcon className="size-4" />
            Add
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="mb-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className="flex flex-col divide-y rounded-lg border border-border">
        {members.map((member) => (
          <li
            key={member.userId}
            className="flex items-center justify-between gap-3 px-4 py-2"
            data-testid="team-member-row"
          >
            <span className="flex min-w-0 items-center gap-2 text-ui">
              <span className="truncate">{member.displayName}</span>
              {member.displayName !== member.userId && (
                <span className="truncate text-muted-foreground">{member.userId}</span>
              )}
              {member.userId === viewerId && <span className="text-muted-foreground">(you)</span>}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {member.role === "owner" ? "Owner" : "Member"}
              </span>
              {isOwner && member.userId !== viewerId && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${member.displayName}`}
                  data-testid="team-remove-member"
                  disabled={removeMember.isPending}
                  onClick={() =>
                    removeMember.mutate(member.userId, {
                      onError: (cause) =>
                        showToast(`Couldn’t remove ${member.displayName}. ${cause.message}`),
                    })
                  }
                >
                  <XIcon className="size-4" />
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BackLink() {
  return (
    <Link
      to="/teams"
      className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeftIcon className="size-4" />
      All teams
    </Link>
  );
}
