import { Loader2Icon, PencilIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { showToast } from "@/components/ui/toast";
import { useAutomationEditors, useSetAutomationEditor } from "@/hooks/useTeams";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import type { TeamMember } from "@/lib/teamsApi";

/**
 * The owner of a team automation picks which team members may edit it. Everyone
 * in the team can already view and run it.
 */
export function AutomationEditorsDialog({
  task,
  members,
  onOpenChange,
}: {
  /** The automation; `null` keeps the dialog closed. */
  task: ScheduledTask | null;
  members: TeamMember[];
  onOpenChange: (open: boolean) => void;
}) {
  const editors = useAutomationEditors(task?.id ?? null);
  const setEditor = useSetAutomationEditor(task?.id ?? "");
  const editorIds = new Set(editors.data?.editors.map((editor) => editor.userId) ?? []);
  const candidates = members.filter((member) => member.userId !== task?.ownerUserId);

  const toggle = (member: TeamMember, canEdit: boolean) =>
    setEditor.mutate(
      { userId: member.userId, canEdit },
      {
        onError: (error) =>
          showToast(`Couldn’t update ${member.displayName}’s access. ${error.message}`),
      },
    );

  return (
    <Dialog open={task !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="automation-editors-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PencilIcon className="size-4" />
            <span>Edit access</span>
          </DialogTitle>
          <DialogDescription>
            Everyone in the team can view and run “{task?.name}”. Choose who else can edit it. Runs
            still use your account.
          </DialogDescription>
        </DialogHeader>
        {editors.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" />
            Loading…
          </div>
        ) : candidates.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Add members to the team to give them edit access.
          </p>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="automation-editors-list">
            {candidates.map((member) => {
              const checked = editorIds.has(member.userId);
              return (
                <li key={member.userId} className="flex items-center justify-between gap-3">
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <Checkbox
                      checked={checked}
                      disabled={setEditor.isPending}
                      onCheckedChange={(value) => toggle(member, value === true)}
                      data-testid={`automation-editor-${member.userId}`}
                    />
                    <span className="truncate">{member.displayName}</span>
                    {member.displayName !== member.userId && (
                      <span className="truncate text-muted-foreground">{member.userId}</span>
                    )}
                  </label>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {checked ? "Can edit" : "Can run"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex justify-end">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
