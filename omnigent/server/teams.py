"""Team access to automations.

A team's members may view and run the automations filed under it; its owner and
the members it names as editors may edit it. Members also hold a Read grant on each
team automation, so its run sessions are shared with them the way any automation
share is (see :mod:`omnigent.server.scheduled.run_sharing`).
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Iterable
from typing import Any, Literal

from omnigent.db.account_authority import target_account_scope
from omnigent.entities import ScheduledTask
from omnigent.server.auth import LEVEL_READ, RESERVED_USER_LOCAL
from omnigent.server.scheduled.run_sharing import revoke_from_task_session, sync_task_session
from omnigent.stores.permission_store import PermissionStore
from omnigent.stores.team_store import TeamStore

_logger = logging.getLogger(__name__)

TeamAutomationRole = Literal["editor", "runner"]


def team_automation_role(
    team_store: TeamStore | None, scheduled_task_id: str, caller_id: str
) -> TeamAutomationRole | None:
    """The caller's role on a team automation they don't own, or ``None``.

    Blocking: call off the event loop.
    """
    if team_store is None:
        return None
    team_id = team_store.team_for_automation(scheduled_task_id)
    if team_id is None or team_store.get_member(team_id, caller_id) is None:
        return None
    return "editor" if team_store.is_editor(scheduled_task_id, caller_id) else "runner"


def _grant_read(permission_store: PermissionStore, user_id: str, task: ScheduledTask) -> bool:
    try:
        account = permission_store.get_user(user_id)
        with target_account_scope(user_id, account.account_generation if account else None):
            permission_store.ensure_user(user_id)
            permission_store.grant_for_scheduled_task(user_id, task.id, LEVEL_READ)
    except Exception:
        _logger.warning(
            "team automation %s: could not share it with %r", task.id, user_id, exc_info=True
        )
        return False
    return True


async def share_with_members(
    task: ScheduledTask,
    member_ids: Iterable[str],
    *,
    permission_store: PermissionStore | None,
    conversation_store: Any,
    app_state: Any,
) -> None:
    """Give each member a Read grant on a team automation, so its runs reach them.

    Best-effort: a failure is logged, and team membership alone still lets them
    view and run it.
    """
    if permission_store is None or not permission_store.supports_scheduled_task_grants:
        return
    owner = task.user_id or RESERVED_USER_LOCAL
    granted = False
    for member_id in member_ids:
        if member_id != owner:
            granted |= await asyncio.to_thread(_grant_read, permission_store, member_id, task)
    if granted:
        await sync_task_session(
            task,
            conversation_store=conversation_store,
            permission_store=permission_store,
            app_state=app_state,
            host_registry=getattr(app_state, "host_registry", None),
        )


async def unshare_with_member(
    task: ScheduledTask, member_id: str, *, permission_store: PermissionStore | None
) -> None:
    """Remove a former member's Read grant on a team automation. Best-effort."""
    if (
        permission_store is None
        or not permission_store.supports_scheduled_task_grants
        or member_id == (task.user_id or RESERVED_USER_LOCAL)
    ):
        return
    try:
        await revoke_from_task_session(task, member_id, permission_store=permission_store)
        await asyncio.to_thread(permission_store.revoke_for_scheduled_task, member_id, task.id)
    except Exception:
        _logger.warning(
            "team automation %s: could not unshare it from %r", task.id, member_id, exc_info=True
        )
