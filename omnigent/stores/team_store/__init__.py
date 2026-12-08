"""Team store: teams, their members, and the automations filed under them.

A team's members may view and run its automations. An automation's owner edits it,
and may let other members edit it too.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Literal

TeamRole = Literal["owner", "member"]
TEAM_ROLES: frozenset[str] = frozenset({"owner", "member"})
MAX_TEAM_NAME_CHARS = 256
MAX_TEAM_DESCRIPTION_CHARS = 1024


@dataclass(frozen=True)
class Team:
    """A team.

    :param id: Bare 32-char hex ID.
    :param name: Display name.
    :param description: Optional description.
    :param created_by: The user who created it.
    :param created_at: Unix epoch seconds.
    """

    id: str
    name: str
    description: str | None
    created_by: str
    created_at: int


@dataclass(frozen=True)
class TeamMember:
    """One user's membership in a team."""

    team_id: str
    user_id: str
    role: TeamRole
    added_by: str
    added_at: int


@dataclass(frozen=True)
class TeamSummary:
    """A team as listed for one of its members, with that member's role."""

    team: Team
    role: TeamRole
    member_count: int
    automation_count: int


class TeamStore(ABC):
    """Persistence for teams, members, team automations and their editors."""

    @abstractmethod
    def create_team(
        self, team_id: str, name: str, description: str | None, created_by: str
    ) -> Team:
        """Insert a team and add *created_by* as its owner."""

    @abstractmethod
    def get_team(self, team_id: str) -> Team | None:
        """Return the team, or ``None``."""

    @abstractmethod
    def delete_team(self, team_id: str) -> list[str]:
        """Delete the team, its members, and its automations' team links and editors.

        :returns: The IDs of the automations that were filed under it.
        """

    @abstractmethod
    def list_teams_for_user(self, user_id: str) -> list[TeamSummary]:
        """Return the teams *user_id* belongs to, by name."""

    @abstractmethod
    def list_members(self, team_id: str) -> list[TeamMember]:
        """Return the team's members, owners first, then by user ID."""

    @abstractmethod
    def get_member(self, team_id: str, user_id: str) -> TeamMember | None:
        """Return *user_id*'s membership, or ``None``."""

    @abstractmethod
    def add_member(self, team_id: str, user_id: str, role: TeamRole, added_by: str) -> TeamMember:
        """Add a member, or change an existing member's role."""

    @abstractmethod
    def remove_member(self, team_id: str, user_id: str) -> bool:
        """Remove a member and their edit access on the team's automations.

        :returns: ``True`` if they were a member.
        """

    @abstractmethod
    def link_automation(self, team_id: str, scheduled_task_id: str) -> None:
        """File an automation under the team."""

    @abstractmethod
    def unlink_automation(self, scheduled_task_id: str) -> None:
        """Remove an automation from its team, with its editors."""

    @abstractmethod
    def team_for_automation(self, scheduled_task_id: str) -> str | None:
        """Return the ID of the team the automation is filed under, or ``None``."""

    @abstractmethod
    def teams_for_automations(self, scheduled_task_ids: list[str]) -> dict[str, str]:
        """Return ``{automation ID: team ID}`` for those filed under a team."""

    @abstractmethod
    def list_automation_ids(self, team_id: str) -> list[str]:
        """Return the IDs of the automations filed under the team."""

    @abstractmethod
    def list_editors(self, scheduled_task_id: str) -> list[str]:
        """Return the members the automation's owner lets edit it, by user ID."""

    @abstractmethod
    def add_editor(self, scheduled_task_id: str, user_id: str, granted_by: str) -> None:
        """Let *user_id* edit the automation."""

    @abstractmethod
    def remove_editor(self, scheduled_task_id: str, user_id: str) -> bool:
        """Take away *user_id*'s edit access. Returns ``True`` if they had it."""

    def is_editor(self, scheduled_task_id: str, user_id: str) -> bool:
        """Whether *user_id* may edit the automation without owning it."""
        return user_id in self.list_editors(scheduled_task_id)
