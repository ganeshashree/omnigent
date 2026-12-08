import { type FormEvent, useEffect, useId, useState } from "react";
import { UsersIcon } from "lucide-react";

import { Label } from "@/components/scheduled/Label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCreateTeam } from "@/hooks/useTeams";
import type { Team } from "@/lib/teamsApi";

/** Ask for a new team's name and description; the creator becomes its owner. */
export function NewTeamDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (team: Team) => void;
}) {
  const createTeam = useCreateTeam();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setError(null);
  }, [open]);

  const trimmed = name.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (trimmed === "" || createTeam.isPending) return;
    setError(null);
    createTeam.mutate(
      { name: trimmed, description: description.trim() || undefined },
      {
        onSuccess: (team) => {
          onOpenChange(false);
          onCreated?.(team);
        },
        onError: (cause) => setError(cause.message),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !createTeam.isPending && onOpenChange(value)}>
      <DialogContent className="sm:max-w-md" data-testid="new-team-dialog">
        <form className="contents" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UsersIcon className="size-4" />
              <span>New team</span>
            </DialogTitle>
            <DialogDescription>
              Team members can view and run the team&apos;s automations. You can add members next.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={nameId}>Name</Label>
              <Input
                id={nameId}
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                maxLength={256}
                placeholder="e.g. Support engineering"
                autoFocus
                data-testid="new-team-name"
                componentId="teams.new.name"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={descriptionId}>Description (optional)</Label>
              <Textarea
                id={descriptionId}
                value={description}
                onChange={(event) => setDescription(event.currentTarget.value)}
                maxLength={1024}
                rows={3}
                placeholder="What this team automates"
                data-testid="new-team-description"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={trimmed === "" || createTeam.isPending}
              data-testid="new-team-create"
              componentId="teams.new.create"
            >
              {createTeam.isPending ? "Creating…" : "Create team"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
