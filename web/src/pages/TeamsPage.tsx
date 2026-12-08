/**
 * Teams page (`/teams`): the teams the viewer belongs to, and New team. Each team
 * opens its page, which lists its members and automations.
 */

import { useState } from "react";
import { Loader2Icon, UsersIcon } from "lucide-react";

import { PageScroll } from "@/components/PageScroll";
import { NewTeamDialog } from "@/components/teams/NewTeamDialog";
import { Button } from "@/components/ui/button";
import { useTeams } from "@/hooks/useTeams";
import { Link, useNavigate } from "@/lib/routing";

export function TeamsPage() {
  const teams = useTeams();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);

  return (
    <PageScroll className="[scrollbar-gutter:stable]" contentClassName="px-4 md:px-6">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">Teams</h1>
          <p className="text-ui text-muted-foreground">
            Create a team, add people, and build, track and run automations together.
          </p>
        </div>
        <Button
          className="shrink-0"
          data-testid="new-team-button"
          componentId="teams.new"
          onClick={() => setCreating(true)}
        >
          New team
        </Button>
      </div>

      {teams.isError ? (
        <div className="flex items-center gap-3 py-8 text-ui text-muted-foreground">
          Couldn’t load your teams.
          <Button variant="outline" size="sm" onClick={() => void teams.refetch()}>
            Retry
          </Button>
        </div>
      ) : teams.isLoading ? (
        <div className="flex items-center gap-2 py-12 text-ui text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Loading teams…
        </div>
      ) : (teams.data ?? []).length === 0 ? (
        <div
          className="flex flex-col items-center gap-2 py-16 text-center"
          data-testid="teams-empty"
        >
          <UsersIcon className="size-8 text-muted-foreground" />
          <p className="font-medium">You’re not in any teams yet</p>
          <p className="max-w-sm text-ui text-muted-foreground">
            Create a team, add your teammates, and file automations under it so anyone on the team
            can view and run them.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="teams-list">
          {(teams.data ?? []).map((team) => (
            <li key={team.id}>
              <Link
                to={`/teams/${team.id}`}
                data-testid="team-row"
                className="flex flex-col gap-1 rounded-lg border border-border px-4 py-3 transition-colors hover:bg-muted/50"
              >
                <span className="flex items-center gap-2">
                  <span className="truncate text-[15px] font-semibold">{team.name}</span>
                  <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {team.role === "owner" ? "Owner" : "Member"}
                  </span>
                </span>
                {team.description && (
                  <span className="truncate text-ui text-muted-foreground">{team.description}</span>
                )}
                <span className="text-ui text-muted-foreground/80">
                  {plural(team.memberCount, "member")} ·{" "}
                  {plural(team.automationCount, "automation")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <NewTeamDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(team) => navigate(`/teams/${team.id}`)}
      />
    </PageScroll>
  );
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
