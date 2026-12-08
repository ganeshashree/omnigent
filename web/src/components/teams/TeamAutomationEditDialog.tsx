import { type FormEvent, useEffect, useId, useMemo, useState } from "react";
import { PencilIcon } from "lucide-react";

import { Label } from "@/components/scheduled/Label";
import { ScheduleFields } from "@/components/scheduled/ScheduleFields";
import { isTriggerPrompt } from "@/components/scheduled/triggerTemplates";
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
import { useUpdateScheduledTask } from "@/hooks/useScheduledTasks";
import { isFeatureEnabled } from "@/lib/capabilities";
import { useServerInfo } from "@/lib/CapabilitiesContext";
import {
  buildRRule,
  parseRRuleToScheduleModel,
  validateSchedule,
  type ScheduleModel,
} from "@/lib/scheduleBuilder";
import type { ScheduledTask, UpdateScheduledTaskInput } from "@/lib/scheduledTasksApi";

/**
 * Edit a teammate's automation: its name, instructions and schedule. Where and as
 * whom it runs stay the owner's, so those settings aren't offered here.
 */
export function TeamAutomationEditDialog({
  task,
  onOpenChange,
}: {
  /** The automation; `null` keeps the dialog closed. */
  task: ScheduledTask | null;
  onOpenChange: (open: boolean) => void;
}) {
  const info = useServerInfo();
  const update = useUpdateScheduledTask();
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [schedule, setSchedule] = useState<ScheduleModel | null>(null);
  const [scheduleTouched, setScheduleTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();
  const promptId = useId();

  // Trigger and workflow prompts are written by their templates, not typed.
  const promptEditable = useMemo(
    () => task !== null && !task.workflowId && !isTriggerPrompt(task.prompt),
    [task],
  );

  useEffect(() => {
    if (task === null) return;
    setName(task.name);
    setPrompt(task.prompt);
    setTimezone(task.timezone);
    setSchedule(task.rrule ? parseRRuleToScheduleModel(task.rrule) : null);
    setScheduleTouched(false);
    setError(null);
  }, [task]);

  const scheduleError =
    schedule !== null && scheduleTouched
      ? validateSchedule(schedule, {
          sessionMode: task?.sessionMode,
          executionTarget: task?.executionTarget,
        })
      : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (task === null || name.trim() === "" || scheduleError) return;
    const input: UpdateScheduledTaskInput = {};
    if (name.trim() !== task.name) input.name = name.trim();
    if (promptEditable && prompt.trim() !== task.prompt.trim()) input.prompt = prompt.trim();
    if (scheduleTouched && schedule !== null) {
      input.rrule = buildRRule(schedule);
      input.timezone = timezone;
    } else if (timezone !== task.timezone && task.rrule) {
      input.rrule = task.rrule;
      input.timezone = timezone;
    }
    if (Object.keys(input).length === 0) {
      onOpenChange(false);
      return;
    }
    setError(null);
    update.mutate(
      { id: task.id, input },
      {
        onSuccess: () => onOpenChange(false),
        onError: (cause) => setError(cause.message),
      },
    );
  };

  return (
    <Dialog open={task !== null} onOpenChange={(value) => !update.isPending && onOpenChange(value)}>
      <DialogContent
        className="max-h-[85dvh] grid-rows-[auto_1fr_auto] sm:max-w-xl"
        data-testid="team-automation-edit-dialog"
      >
        <form className="contents" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PencilIcon className="size-4" />
              <span>Edit team automation</span>
            </DialogTitle>
            <DialogDescription>
              Runs keep using the owner&apos;s agent, host and account.
            </DialogDescription>
          </DialogHeader>
          <div className="-mx-1 min-h-0 space-y-4 overflow-y-auto px-1">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={nameId}>Name</Label>
              <Input
                id={nameId}
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                data-testid="team-automation-edit-name"
                componentId="teams.automation.edit.name"
              />
            </div>
            {promptEditable && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={promptId}>Instructions</Label>
                <Textarea
                  id={promptId}
                  value={prompt}
                  onChange={(event) => setPrompt(event.currentTarget.value)}
                  rows={6}
                  data-testid="team-automation-edit-prompt"
                />
              </div>
            )}
            {schedule !== null && (
              <div className="flex flex-col gap-1.5">
                <Label>Schedule</Label>
                <ScheduleFields
                  model={schedule}
                  anchoredScheduling={isFeatureEnabled(info, "automations_v2")}
                  sessionMode={task?.sessionMode}
                  executionTarget={task?.executionTarget}
                  timezone={timezone}
                  onTimezoneChange={setTimezone}
                  onChange={(next) => {
                    setSchedule(next);
                    setScheduleTouched(true);
                  }}
                />
                {scheduleError && <p className="text-sm text-destructive">{scheduleError}</p>}
              </div>
            )}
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
              disabled={name.trim() === "" || Boolean(scheduleError) || update.isPending}
              data-testid="team-automation-edit-save"
              componentId="teams.automation.edit.save"
            >
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
