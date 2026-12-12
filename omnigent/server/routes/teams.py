"""Teams (``/v1/teams``): create teams, manage members, and list a caller's teams.

A team's automations are listed and edited through the scheduled-tasks router
(``/v1/teams/{id}/automations``, ``/v1/scheduled-tasks/{id}/editors``).
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field

from omnigent.db.account_authority import target_account_scope
from omnigent.entities import ScheduledTask
from omnigent.errors import ErrorCode, OmnigentError
from omnigent.server.auth import AuthProvider, canonical_grantee_id
from omnigent.server.feature_flags import DeploymentGate, deployment_gate_enabled
from omnigent.server.routes._auth_helpers import require_user
from omnigent.server.routes.scheduled_task_permissions import (
    display_names_or_ids,
    request_from_agent,
)
from omnigent.server.session_sharing import is_reserved_grantee
from omnigent.server.teams import share_with_members, unshare_with_member
from omnigent.stores import ConversationStore, PermissionStore
from omnigent.stores.permission_store import require_grantee_id_fits
from omnigent.stores.scheduled_task_store import ScheduledTaskStore
from omnigent.stores.team_store import (
    MAX_TEAM_DESCRIPTION_CHARS,
    MAX_TEAM_NAME_CHARS,
    Team,
    TeamMember,
    TeamStore,
)


class CreateTeamRequest(BaseModel):
    """Body for ``POST /v1/teams``."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=MAX_TEAM_NAME_CHARS)
    description: str | None = Field(default=None, max_length=MAX_TEAM_DESCRIPTION_CHARS)


class AddTeamMemberRequest(BaseModel):
    """Body for ``POST /v1/teams/{id}/members``."""

    model_config = ConfigDict(extra="forbid")

    user_id: str = Field(min_length=1)


def _team_response(team: Team) -> dict[str, Any]:
    return {
        "id": team.id,
        "name": team.name,
        "description": team.description,
        "created_by": team.created_by,
        "created_at": team.created_at,
    }


def create_teams_router(
    team_store: TeamStore,
    *,
    scheduled_task_store: ScheduledTaskStore | None,
    permission_store: PermissionStore | None,
    conversation_store: ConversationStore,
    auth_provider: AuthProvider | None,
    automations: DeploymentGate = True,
) -> APIRouter:
    """Build the teams router, mounted with ``prefix="/v1"``.

    Teams need signed-in users, so every route answers 404 on a single-user server,
    and agents may not call them.
    """

    def require_teams(request: Request) -> None:
        if not deployment_gate_enabled(automations, "automations") or auth_provider is None:
            raise HTTPException(status_code=404, detail="not found")
        if request_from_agent(request):
            raise OmnigentError("Agents cannot manage teams", code=ErrorCode.FORBIDDEN)

    router = APIRouter(dependencies=[Depends(require_teams)])

    def _caller(request: Request) -> str:
        user_id = require_user(request, auth_provider)
        assert user_id is not None
        return user_id

    async def _require_membership(team_id: str, caller: str) -> tuple[Team, TeamMember]:
        team = await asyncio.to_thread(team_store.get_team, team_id)
        member = (
            await asyncio.to_thread(team_store.get_member, team_id, caller)
            if team is not None
            else None
        )
        if team is None or member is None:
            raise OmnigentError("Team not found", code=ErrorCode.NOT_FOUND)
        return team, member

    async def _team_automations(team_id: str) -> list[ScheduledTask]:
        if scheduled_task_store is None:
            return []
        task_ids = await asyncio.to_thread(team_store.list_automation_ids, team_id)
        loaded = await asyncio.to_thread(scheduled_task_store.get_many, task_ids)
        return [
            task
            for task_id in task_ids
            if (task := loaded.get(task_id)) is not None and task.state != "deleted"
        ]

    async def _members_response(team_id: str) -> list[dict[str, Any]]:
        members = await asyncio.to_thread(team_store.list_members, team_id)
        ids = [member.user_id for member in members]
        names = (
            await asyncio.to_thread(display_names_or_ids, permission_store, ids)
            if permission_store is not None and ids
            else {}
        )
        return [
            {
                "user_id": member.user_id,
                "display_name": names.get(member.user_id, member.user_id),
                "role": member.role,
                "added_by": member.added_by,
                "added_at": member.added_at,
            }
            for member in members
        ]

    @router.get("/teams")
    async def list_teams(request: Request) -> dict[str, Any]:
        """List the teams the caller belongs to, with their role and counts."""
        caller = _caller(request)
        summaries = await asyncio.to_thread(team_store.list_teams_for_user, caller)
        return {
            "teams": [
                {
                    **_team_response(summary.team),
                    "role": summary.role,
                    "member_count": summary.member_count,
                    "automation_count": summary.automation_count,
                }
                for summary in summaries
            ]
        }

    @router.post("/teams")
    async def create_team(request: Request, body: CreateTeamRequest) -> dict[str, Any]:
        """Create a team; the caller becomes its owner and first member."""
        caller = _caller(request)
        name = body.name.strip()
        if not name:
            raise OmnigentError("Name the team", code=ErrorCode.INVALID_INPUT)
        description = (body.description or "").strip() or None
        team = await asyncio.to_thread(
            team_store.create_team, uuid.uuid4().hex, name, description, caller
        )
        return {**_team_response(team), "role": "owner", "member_count": 1, "automation_count": 0}

    @router.get("/teams/{team_id}")
    async def get_team(request: Request, team_id: str) -> dict[str, Any]:
        """Return a team the caller belongs to, with its members and the caller's role."""
        caller = _caller(request)
        team, member = await _require_membership(team_id, caller)
        return {
            **_team_response(team),
            "role": member.role,
            "members": await _members_response(team_id),
        }

    @router.delete("/teams/{team_id}", status_code=204, response_model=None)
    async def delete_team(request: Request, team_id: str) -> Response:
        """Delete a team. Its automations stay with their owners, unshared from the team."""
        caller = _caller(request)
        _, member = await _require_membership(team_id, caller)
        if member.role != "owner":
            raise OmnigentError("Only a team owner can delete the team", code=ErrorCode.FORBIDDEN)
        tasks = await _team_automations(team_id)
        members = await asyncio.to_thread(team_store.list_members, team_id)
        await asyncio.to_thread(team_store.delete_team, team_id)
        for task in tasks:
            for former in members:
                await unshare_with_member(task, former.user_id, permission_store=permission_store)
        return Response(status_code=204)

    @router.post("/teams/{team_id}/members")
    async def add_team_member(
        request: Request, team_id: str, body: AddTeamMemberRequest
    ) -> dict[str, Any]:
        """Add a user to a team. Owner only, since members can run its automations."""
        caller = _caller(request)
        _, member = await _require_membership(team_id, caller)
        if member.role != "owner":
            raise OmnigentError("Only a team owner can add members", code=ErrorCode.FORBIDDEN)
        user_id = canonical_grantee_id(auth_provider, body.user_id)
        require_grantee_id_fits(user_id)
        if not user_id or is_reserved_grantee(user_id):
            raise OmnigentError("Name a user to add", code=ErrorCode.INVALID_INPUT)
        if permission_store is not None:
            account = await asyncio.to_thread(permission_store.get_user, user_id)
            with target_account_scope(user_id, account.account_generation if account else None):
                await asyncio.to_thread(permission_store.ensure_user, user_id)
        existing = await asyncio.to_thread(team_store.get_member, team_id, user_id)
        if existing is None:
            await asyncio.to_thread(team_store.add_member, team_id, user_id, "member", caller)
            for task in await _team_automations(team_id):
                await share_with_members(
                    task,
                    [user_id],
                    permission_store=permission_store,
                    conversation_store=conversation_store,
                    app_state=request.app.state,
                )
        return {"members": await _members_response(team_id)}

    @router.delete("/teams/{team_id}/members/{target_user_id:path}")
    async def remove_team_member(
        request: Request, team_id: str, target_user_id: str
    ) -> dict[str, Any]:
        """Remove a member. Owners remove anyone; members may only leave.

        A leaving member's own automations leave the team with them.
        """
        caller = _caller(request)
        _, member = await _require_membership(team_id, caller)
        if target_user_id != caller and member.role != "owner":
            raise OmnigentError(
                "Only a team owner can remove other members", code=ErrorCode.FORBIDDEN
            )
        target = await asyncio.to_thread(team_store.get_member, team_id, target_user_id)
        if target is None:
            return {"members": await _members_response(team_id)}
        members = await asyncio.to_thread(team_store.list_members, team_id)
        if target.role == "owner" and sum(m.role == "owner" for m in members) == 1:
            raise OmnigentError(
                "A team needs an owner: delete the team instead", code=ErrorCode.INVALID_INPUT
            )
        await asyncio.to_thread(team_store.remove_member, team_id, target_user_id)
        for task in await _team_automations(team_id):
            if task.user_id == target_user_id:
                await asyncio.to_thread(team_store.unlink_automation, task.id)
                for remaining in members:
                    await unshare_with_member(
                        task, remaining.user_id, permission_store=permission_store
                    )
            else:
                await unshare_with_member(task, target_user_id, permission_store=permission_store)
        return {"members": await _members_response(team_id)}

    return router
