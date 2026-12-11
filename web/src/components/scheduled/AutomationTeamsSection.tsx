import type { ReactNode } from "react";
import { ChevronRightIcon, Loader2Icon, UsersIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useTeamAutomations, useTeams, useTeamsEnabled } from "@/hooks/useTeams";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import type { TeamSummary } from "@/lib/teamsApi";

interface AutomationTeamsSectionProps {
  renderAutomation: (task: ScheduledTask) => ReactNode;
}

export function AutomationTeamsSection({ renderAutomation }: AutomationTeamsSectionProps) {
  const enabled = useTeamsEnabled();
  if (!enabled) return null;

  return (
    <Collapsible className="mb-6 rounded-lg border border-border">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="group h-11 w-full justify-start gap-2 px-3"
          componentId="tasks.teams.toggle"
        >
          <UsersIcon className="size-4 text-muted-foreground" aria-hidden="true" />
          <span className="flex-1 text-left font-medium">Teams</span>
          <ChevronRightIcon
            className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-90"
            aria-hidden="true"
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <AutomationTeamsList renderAutomation={renderAutomation} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function AutomationTeamsList({ renderAutomation }: AutomationTeamsSectionProps) {
  const teams = useTeams();

  if (teams.isLoading) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 px-3 py-4 text-ui text-muted-foreground"
      >
        <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
        Loading teams…
      </div>
    );
  }

  if (teams.isError) {
    return (
      <div role="alert" className="flex items-center justify-between gap-3 px-3 py-3 text-ui">
        <span>Couldn’t load teams.</span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void teams.refetch()}
          componentId="tasks.teams.retry"
        >
          Retry
        </Button>
      </div>
    );
  }

  if (!teams.data?.length) {
    return <p className="px-3 py-4 text-ui text-muted-foreground">You’re not in any teams yet.</p>;
  }

  return (
    <ul aria-label="Your teams" className="flex flex-col gap-1 px-2 pb-2">
      {teams.data.map((team) => (
        <li key={team.id}>
          <Collapsible>
            <CollapsibleTrigger className="group flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-ui outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
              <ChevronRightIcon
                className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate" title={team.name}>
                {team.name}
              </span>{" "}
              <span className="shrink-0 text-sm text-muted-foreground">
                {team.automationCount} {team.automationCount === 1 ? "automation" : "automations"}
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent
              role="region"
              aria-label={`${team.name} automations`}
              className="pb-2 pl-6"
            >
              <TeamAutomations team={team} renderAutomation={renderAutomation} />
            </CollapsibleContent>
          </Collapsible>
        </li>
      ))}
    </ul>
  );
}

function TeamAutomations({
  team,
  renderAutomation,
}: AutomationTeamsSectionProps & { team: TeamSummary }) {
  const automations = useTeamAutomations(team.id);

  if (automations.isLoading) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 px-3 py-4 text-ui text-muted-foreground"
      >
        <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
        Loading automations…
      </div>
    );
  }

  if (automations.isError) {
    return (
      <div role="alert" className="flex items-center justify-between gap-3 px-3 py-3 text-ui">
        <span>Couldn’t load this team’s automations.</span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void automations.refetch()}
          componentId="tasks.teams.automations.retry"
        >
          Retry
        </Button>
      </div>
    );
  }

  if (!automations.data?.length) {
    return (
      <p className="px-3 py-4 text-ui text-muted-foreground">No automations in this team yet.</p>
    );
  }

  return (
    <ul aria-label={`${team.name} automations`} className="flex flex-col gap-2 py-2">
      {automations.data.map((task) => (
        <li key={task.id}>{renderAutomation(task)}</li>
      ))}
    </ul>
  );
}
