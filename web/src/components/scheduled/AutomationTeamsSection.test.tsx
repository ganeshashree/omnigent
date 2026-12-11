import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CapabilitiesProvider } from "@/lib/CapabilitiesContext";
import { SERVER_INFO_OFFLINE_FALLBACK } from "@/lib/bootCapabilities";
import type { ServerInfo } from "@/lib/capabilities";
import { basenamedRouting, RoutingProvider } from "@/lib/routing";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";
import { listTeamAutomations, listTeams, type TeamSummary } from "@/lib/teamsApi";
import type * as TeamsApiModule from "@/lib/teamsApi";
import { renderWithQueryClient } from "@/test/renderWithQueryClient";
import { AutomationTeamsSection } from "./AutomationTeamsSection";

// Membership and failures come from the API; the component and query hooks are real.
vi.mock("@/lib/teamsApi", async (importOriginal) => ({
  ...(await importOriginal<typeof TeamsApiModule>()),
  listTeams: vi.fn(),
  listTeamAutomations: vi.fn(),
}));

const INFO: ServerInfo = { ...SERVER_INFO_OFFLINE_FALLBACK, teams: true, single_user: false };
const TEAMS: TeamSummary[] = [
  {
    id: "launch-id",
    name: "Launch team",
    description: null,
    createdBy: "owner",
    createdAt: 1,
    role: "member",
    memberCount: 2,
    automationCount: 1,
  },
  {
    id: "design-id",
    name: "Design team",
    description: null,
    createdBy: "owner",
    createdAt: 1,
    role: "owner",
    memberCount: 2,
    automationCount: 0,
  },
];

const AUTOMATION: ScheduledTask = {
  id: "brief-id",
  name: "Daily release brief",
  prompt: "Summarize the release",
  rrule: "FREQ=DAILY;BYHOUR=9;BYMINUTE=0",
  ownerUserId: "owner",
  agentId: "agent-id",
  timezone: "UTC",
  createdAt: 1,
  updatedAt: 1,
  modelOverride: null,
  reasoningEffort: null,
  permissionMode: null,
  mcpServices: [],
  sessionMode: "new",
  sessionId: null,
  workspace: null,
  hostId: null,
  executionTarget: "connected_host",
  projectId: null,
  state: "active",
  lastRunAt: null,
  lastRunStatus: null,
  lastRunConversationId: null,
  nextRunAt: null,
  teamId: "launch-id",
  viewerRole: "runner",
};

function CurrentPath() {
  return <div aria-label="Current path">{useLocation().pathname}</div>;
}

function renderSection({
  info = INFO,
  basename = "",
}: { info?: ServerInfo | "loading"; basename?: string } = {}) {
  return renderWithQueryClient(
    <CapabilitiesProvider info={info}>
      <MemoryRouter initialEntries={[`${basename}/tasks`]}>
        <RoutingProvider value={basenamedRouting(basename)}>
          <AutomationTeamsSection renderAutomation={(task) => <span>{task.name}</span>} />
          <CurrentPath />
        </RoutingProvider>
      </MemoryRouter>
    </CapabilitiesProvider>,
  );
}

beforeEach(() => {
  vi.mocked(listTeams).mockResolvedValue(TEAMS);
  vi.mocked(listTeamAutomations).mockImplementation(async (teamId) =>
    teamId === "launch-id" ? [AUTOMATION] : [],
  );
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Teams on the Automations page", () => {
  it("loads the viewer's teams on expansion and hides them when collapsed", async () => {
    const user = userEvent.setup();
    renderSection();
    const toggle = screen.getByRole("button", { name: "Teams" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(listTeams).not.toHaveBeenCalled();
    expect(listTeamAutomations).not.toHaveBeenCalled();

    await user.click(toggle);
    const teams = await screen.findByRole("list", { name: "Your teams" });
    expect(within(teams).getAllByRole("button")).toHaveLength(2);
    expect(within(teams).getByRole("button", { name: "Launch team 1 automation" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(
      within(teams).getByRole("button", { name: "Design team 0 automations" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(listTeamAutomations).not.toHaveBeenCalled();
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "Your teams" })).not.toBeInTheDocument();
  });

  it("loads only the expanded team's automations inline and keeps the current route", async () => {
    const user = userEvent.setup();
    renderSection({ basename: "/workspace" });
    await user.click(screen.getByRole("button", { name: "Teams" }));
    const team = await screen.findByRole("button", { name: "Launch team 1 automation" });
    await user.click(team);
    expect(await screen.findByText("Daily release brief")).toBeVisible();
    expect(team).toHaveAttribute("aria-expanded", "true");
    expect(listTeamAutomations).toHaveBeenCalledExactlyOnceWith("launch-id");
    expect(screen.getByLabelText("Current path")).toHaveTextContent("/workspace/tasks");
    await user.click(team);
    expect(screen.queryByText("Daily release brief")).not.toBeInTheDocument();
    expect(team).toHaveAttribute("aria-expanded", "false");
  });

  it("lets multiple teams stay expanded and collapse independently", async () => {
    const user = userEvent.setup();
    renderSection();
    await user.click(screen.getByRole("button", { name: "Teams" }));
    const launch = await screen.findByRole("button", { name: "Launch team 1 automation" });
    const design = screen.getByRole("button", { name: "Design team 0 automations" });
    await user.click(launch);
    await screen.findByText("Daily release brief");
    await user.click(design);
    expect(await screen.findByText("No automations in this team yet.")).toBeVisible();
    expect(launch).toHaveAttribute("aria-expanded", "true");
    expect(design).toHaveAttribute("aria-expanded", "true");
    await user.click(launch);
    expect(screen.getByText("No automations in this team yet.")).toBeVisible();
    expect(design).toHaveAttribute("aria-expanded", "true");
  });

  it("shows every returned automation inside its team", async () => {
    vi.mocked(listTeamAutomations).mockResolvedValue([
      AUTOMATION,
      { ...AUTOMATION, id: "weekly-id", name: "Weekly review" },
    ]);
    const user = userEvent.setup();
    renderSection();
    await user.click(screen.getByRole("button", { name: "Teams" }));
    await user.click(await screen.findByRole("button", { name: "Launch team 1 automation" }));
    const automations = await screen.findByRole("list", { name: "Launch team automations" });
    expect(within(automations).getAllByRole("listitem")).toHaveLength(2);
    expect(within(automations).getByText("Daily release brief")).toBeVisible();
    expect(within(automations).getByText("Weekly review")).toBeVisible();
  });

  it("shows loading inside the expanded team while its automations are pending", async () => {
    vi.mocked(listTeamAutomations).mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderSection();
    await user.click(screen.getByRole("button", { name: "Teams" }));
    await user.click(await screen.findByRole("button", { name: "Launch team 1 automation" }));
    const region = screen.getByRole("region", { name: "Launch team automations" });
    expect(within(region).getByRole("status")).toHaveTextContent("Loading automations…");
    expect(screen.getByRole("button", { name: "Design team 0 automations" })).toBeVisible();
  });

  it("retries a failed automation request within the same team", async () => {
    vi.mocked(listTeamAutomations)
      .mockRejectedValueOnce(new Error("Unavailable"))
      .mockResolvedValue([AUTOMATION]);
    const user = userEvent.setup();
    renderSection();
    await user.click(screen.getByRole("button", { name: "Teams" }));
    await user.click(await screen.findByRole("button", { name: "Launch team 1 automation" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t load this team’s automations.",
    );
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Daily release brief")).toBeVisible();
    expect(listTeamAutomations).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText("Current path")).toHaveTextContent("/tasks");
  });

  it("can be expanded and collapsed using the keyboard", async () => {
    const user = userEvent.setup();
    renderSection();
    await user.tab();
    const toggle = screen.getByRole("button", { name: "Teams" });
    expect(toggle).toHaveFocus();
    await user.keyboard("{Enter}");
    await screen.findByRole("list", { name: "Your teams" });
    await user.tab();
    const team = screen.getByRole("button", { name: "Launch team 1 automation" });
    expect(team).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(await screen.findByText("Daily release brief")).toBeVisible();
    await user.keyboard(" ");
    expect(team).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Daily release brief")).not.toBeInTheDocument();
    await user.tab({ shift: true });
    await user.keyboard(" ");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("shows loading while the membership request is pending", async () => {
    vi.mocked(listTeams).mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderSection();
    await user.click(screen.getByRole("button", { name: "Teams" }));
    expect(screen.getByRole("status")).toHaveTextContent("Loading teams…");
  });

  it("explains when the viewer has no teams", async () => {
    vi.mocked(listTeams).mockResolvedValue([]);
    const user = userEvent.setup();
    renderSection();
    await user.click(screen.getByRole("button", { name: "Teams" }));
    expect(await screen.findByText("You’re not in any teams yet.")).toBeVisible();
  });

  it("lets the viewer retry a failed membership request", async () => {
    vi.mocked(listTeams).mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValue(TEAMS);
    const user = userEvent.setup();
    renderSection();
    await user.click(screen.getByRole("button", { name: "Teams" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load teams.");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: "Launch team 1 automation" })).toBeVisible();
  });

  it.each<[string, ServerInfo | "loading"]>([
    ["teams are unsupported", { ...INFO, teams: false }],
    ["the server is single-user", { ...INFO, single_user: true }],
    ["capabilities are loading", "loading"],
  ])("does not show or fetch teams when %s", (_scenario, info) => {
    renderSection({ info });
    expect(screen.queryByRole("button", { name: "Teams" })).not.toBeInTheDocument();
    expect(listTeams).not.toHaveBeenCalled();
  });
});
