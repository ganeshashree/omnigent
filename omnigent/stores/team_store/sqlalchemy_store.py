"""SQLAlchemy-backed team store."""

from __future__ import annotations

from typing import Any, cast

from sqlalchemy import CursorResult, Result, case, delete, func, select
from sqlalchemy.orm import Session

from omnigent.db.db_models import (
    SqlTeam,
    SqlTeamAutomation,
    SqlTeamAutomationEditor,
    SqlTeamMember,
    current_workspace_id,
)
from omnigent.db.utils import (
    SchemaPolicy,
    get_or_create_engine,
    make_named_managed_session_maker,
    now_epoch,
    run_write_transaction,
    schema_options,
)
from omnigent.errors import ErrorCode, OmnigentError
from omnigent.stores.team_store import (
    TEAM_ROLES,
    Team,
    TeamMember,
    TeamRole,
    TeamStore,
    TeamSummary,
)


def _deleted_rows(result: Result[Any]) -> int:
    """The number of rows a ``DELETE`` removed."""
    return cast(CursorResult[Any], result).rowcount


def _team(row: SqlTeam) -> Team:
    return Team(
        id=row.id,
        name=row.name,
        description=row.description,
        created_by=row.created_by,
        created_at=row.created_at,
    )


def _member(row: SqlTeamMember) -> TeamMember:
    role: TeamRole = "owner" if row.role == "owner" else "member"
    return TeamMember(
        team_id=row.team_id,
        user_id=row.user_id,
        role=role,
        added_by=row.added_by,
        added_at=row.added_at,
    )


class SqlAlchemyTeamStore(TeamStore):
    """Keeps teams in the server's database; every query is scoped by ``workspace_id``."""

    def __init__(self, storage_location: str, *, schema_policy: SchemaPolicy = "create") -> None:
        """:param storage_location: SQLAlchemy database URI, e.g. ``"sqlite:///chat.db"``."""
        self.storage_location = storage_location
        self._engine = get_or_create_engine(storage_location, **schema_options(schema_policy))
        self._session = make_named_managed_session_maker(
            self._engine, query_name_prefix="omnigent.team_store"
        )
        self._session_immediate = make_named_managed_session_maker(
            self._engine, query_name_prefix="omnigent.team_store", immediate=True
        )

    # ── Teams ──────────────────────────────────────────────────────────────

    def create_team(
        self, team_id: str, name: str, description: str | None, created_by: str
    ) -> Team:
        created_at = now_epoch()

        def write(session: Session) -> Team:
            row = SqlTeam(
                id=team_id,
                name=name,
                description=description,
                created_by=created_by,
                created_at=created_at,
            )
            session.add(row)
            session.add(
                SqlTeamMember(
                    team_id=team_id,
                    user_id=created_by,
                    role="owner",
                    added_by=created_by,
                    added_at=created_at,
                )
            )
            return _team(row)

        return run_write_transaction(self._session_immediate, "create_team", write)

    def get_team(self, team_id: str) -> Team | None:
        with self._session("get_team") as session:
            row = session.get(SqlTeam, (current_workspace_id(), team_id))
            return _team(row) if row is not None else None

    def delete_team(self, team_id: str) -> list[str]:
        workspace_id = current_workspace_id()

        def write(session: Session) -> list[str]:
            task_ids = list(
                session.scalars(
                    select(SqlTeamAutomation.scheduled_task_id).where(
                        SqlTeamAutomation.workspace_id == workspace_id,
                        SqlTeamAutomation.team_id == team_id,
                    )
                )
            )
            if task_ids:
                session.execute(
                    delete(SqlTeamAutomationEditor).where(
                        SqlTeamAutomationEditor.workspace_id == workspace_id,
                        SqlTeamAutomationEditor.scheduled_task_id.in_(task_ids),
                    )
                )
            session.execute(
                delete(SqlTeamAutomation).where(
                    SqlTeamAutomation.workspace_id == workspace_id,
                    SqlTeamAutomation.team_id == team_id,
                )
            )
            session.execute(
                delete(SqlTeamMember).where(
                    SqlTeamMember.workspace_id == workspace_id,
                    SqlTeamMember.team_id == team_id,
                )
            )
            session.execute(
                delete(SqlTeam).where(SqlTeam.workspace_id == workspace_id, SqlTeam.id == team_id)
            )
            return task_ids

        return run_write_transaction(self._session_immediate, "delete_team", write)

    def list_teams_for_user(self, user_id: str) -> list[TeamSummary]:
        workspace_id = current_workspace_id()
        with self._session("list_teams_for_member") as session:
            memberships = session.execute(
                select(SqlTeam, SqlTeamMember.role)
                .join(
                    SqlTeamMember,
                    (SqlTeamMember.workspace_id == SqlTeam.workspace_id)
                    & (SqlTeamMember.team_id == SqlTeam.id),
                )
                .where(
                    SqlTeamMember.workspace_id == workspace_id, SqlTeamMember.user_id == user_id
                )
                .order_by(SqlTeam.name, SqlTeam.id)
            ).all()
            team_ids = [team.id for team, _ in memberships]
            if not team_ids:
                return []
            member_counts = dict(
                session.execute(
                    select(SqlTeamMember.team_id, func.count())
                    .where(
                        SqlTeamMember.workspace_id == workspace_id,
                        SqlTeamMember.team_id.in_(team_ids),
                    )
                    .group_by(SqlTeamMember.team_id)
                )
                .tuples()
                .all()
            )
            automation_counts = dict(
                session.execute(
                    select(SqlTeamAutomation.team_id, func.count())
                    .where(
                        SqlTeamAutomation.workspace_id == workspace_id,
                        SqlTeamAutomation.team_id.in_(team_ids),
                    )
                    .group_by(SqlTeamAutomation.team_id)
                )
                .tuples()
                .all()
            )
            return [
                TeamSummary(
                    team=_team(team),
                    role="owner" if role == "owner" else "member",
                    member_count=member_counts.get(team.id, 0),
                    automation_count=automation_counts.get(team.id, 0),
                )
                for team, role in memberships
            ]

    # ── Members ────────────────────────────────────────────────────────────

    def list_members(self, team_id: str) -> list[TeamMember]:
        with self._session("list_team_members") as session:
            rows = session.scalars(
                select(SqlTeamMember)
                .where(
                    SqlTeamMember.workspace_id == current_workspace_id(),
                    SqlTeamMember.team_id == team_id,
                )
                .order_by(case((SqlTeamMember.role == "owner", 0), else_=1), SqlTeamMember.user_id)
            )
            return [_member(row) for row in rows]

    def get_member(self, team_id: str, user_id: str) -> TeamMember | None:
        with self._session("get_team_member") as session:
            row = session.get(SqlTeamMember, (current_workspace_id(), team_id, user_id))
            return _member(row) if row is not None else None

    def add_member(self, team_id: str, user_id: str, role: TeamRole, added_by: str) -> TeamMember:
        if role not in TEAM_ROLES:
            raise OmnigentError(f"Unknown team role {role!r}", code=ErrorCode.INVALID_INPUT)
        added_at = now_epoch()

        def write(session: Session) -> TeamMember:
            workspace_id = current_workspace_id()
            if session.get(SqlTeam, (workspace_id, team_id)) is None:
                raise OmnigentError("Team not found", code=ErrorCode.NOT_FOUND)
            row = session.get(SqlTeamMember, (workspace_id, team_id, user_id))
            if row is None:
                row = SqlTeamMember(
                    team_id=team_id,
                    user_id=user_id,
                    role=role,
                    added_by=added_by,
                    added_at=added_at,
                )
                session.add(row)
            else:
                row.role = role
            return _member(row)

        return run_write_transaction(self._session_immediate, "add_team_member", write)

    def remove_member(self, team_id: str, user_id: str) -> bool:
        workspace_id = current_workspace_id()

        def write(session: Session) -> bool:
            removed = _deleted_rows(
                session.execute(
                    delete(SqlTeamMember).where(
                        SqlTeamMember.workspace_id == workspace_id,
                        SqlTeamMember.team_id == team_id,
                        SqlTeamMember.user_id == user_id,
                    )
                )
            )
            task_ids = select(SqlTeamAutomation.scheduled_task_id).where(
                SqlTeamAutomation.workspace_id == workspace_id,
                SqlTeamAutomation.team_id == team_id,
            )
            session.execute(
                delete(SqlTeamAutomationEditor).where(
                    SqlTeamAutomationEditor.workspace_id == workspace_id,
                    SqlTeamAutomationEditor.user_id == user_id,
                    SqlTeamAutomationEditor.scheduled_task_id.in_(task_ids),
                )
            )
            return bool(removed)

        return run_write_transaction(self._session_immediate, "remove_team_member", write)

    # ── Team automations ───────────────────────────────────────────────────

    def link_automation(self, team_id: str, scheduled_task_id: str) -> None:
        created_at = now_epoch()

        def write(session: Session) -> None:
            workspace_id = current_workspace_id()
            row = session.get(SqlTeamAutomation, (workspace_id, scheduled_task_id))
            if row is None:
                session.add(
                    SqlTeamAutomation(
                        scheduled_task_id=scheduled_task_id,
                        team_id=team_id,
                        created_at=created_at,
                    )
                )
            else:
                row.team_id = team_id

        run_write_transaction(self._session_immediate, "file_automation_under_team", write)

    def unlink_automation(self, scheduled_task_id: str) -> None:
        workspace_id = current_workspace_id()

        def write(session: Session) -> None:
            session.execute(
                delete(SqlTeamAutomationEditor).where(
                    SqlTeamAutomationEditor.workspace_id == workspace_id,
                    SqlTeamAutomationEditor.scheduled_task_id == scheduled_task_id,
                )
            )
            session.execute(
                delete(SqlTeamAutomation).where(
                    SqlTeamAutomation.workspace_id == workspace_id,
                    SqlTeamAutomation.scheduled_task_id == scheduled_task_id,
                )
            )

        run_write_transaction(self._session_immediate, "remove_automation_from_team", write)

    def team_for_automation(self, scheduled_task_id: str) -> str | None:
        with self._session("get_automation_team") as session:
            row = session.get(SqlTeamAutomation, (current_workspace_id(), scheduled_task_id))
            return row.team_id if row is not None else None

    def teams_for_automations(self, scheduled_task_ids: list[str]) -> dict[str, str]:
        if not scheduled_task_ids:
            return {}
        with self._session("get_automations_teams") as session:
            rows = (
                session.execute(
                    select(SqlTeamAutomation.scheduled_task_id, SqlTeamAutomation.team_id).where(
                        SqlTeamAutomation.workspace_id == current_workspace_id(),
                        SqlTeamAutomation.scheduled_task_id.in_(scheduled_task_ids),
                    )
                )
                .tuples()
                .all()
            )
            return dict(rows)

    def list_automation_ids(self, team_id: str) -> list[str]:
        with self._session("list_team_automations") as session:
            return list(
                session.scalars(
                    select(SqlTeamAutomation.scheduled_task_id)
                    .where(
                        SqlTeamAutomation.workspace_id == current_workspace_id(),
                        SqlTeamAutomation.team_id == team_id,
                    )
                    .order_by(SqlTeamAutomation.created_at.desc())
                )
            )

    # ── Editors ────────────────────────────────────────────────────────────

    def list_editors(self, scheduled_task_id: str) -> list[str]:
        with self._session("list_team_automation_editors") as session:
            return list(
                session.scalars(
                    select(SqlTeamAutomationEditor.user_id)
                    .where(
                        SqlTeamAutomationEditor.workspace_id == current_workspace_id(),
                        SqlTeamAutomationEditor.scheduled_task_id == scheduled_task_id,
                    )
                    .order_by(SqlTeamAutomationEditor.user_id)
                )
            )

    def add_editor(self, scheduled_task_id: str, user_id: str, granted_by: str) -> None:
        granted_at = now_epoch()

        def write(session: Session) -> None:
            key = (current_workspace_id(), scheduled_task_id, user_id)
            if session.get(SqlTeamAutomationEditor, key) is None:
                session.add(
                    SqlTeamAutomationEditor(
                        scheduled_task_id=scheduled_task_id,
                        user_id=user_id,
                        granted_by=granted_by,
                        granted_at=granted_at,
                    )
                )

        run_write_transaction(self._session_immediate, "grant_team_automation_edit", write)

    def remove_editor(self, scheduled_task_id: str, user_id: str) -> bool:
        def write(session: Session) -> bool:
            return bool(
                _deleted_rows(
                    session.execute(
                        delete(SqlTeamAutomationEditor).where(
                            SqlTeamAutomationEditor.workspace_id == current_workspace_id(),
                            SqlTeamAutomationEditor.scheduled_task_id == scheduled_task_id,
                            SqlTeamAutomationEditor.user_id == user_id,
                        )
                    )
                )
            )

        return run_write_transaction(self._session_immediate, "revoke_team_automation_edit", write)

    def is_editor(self, scheduled_task_id: str, user_id: str) -> bool:
        with self._session("check_team_automation_editor") as session:
            key = (current_workspace_id(), scheduled_task_id, user_id)
            return session.get(SqlTeamAutomationEditor, key) is not None
