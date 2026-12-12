"""Teams: members view and run team automations; the owner and editors edit them."""

from __future__ import annotations

from pathlib import Path

import pytest

from omnigent.stores.permission_store.sqlalchemy_store import SqlAlchemyPermissionStore
from omnigent.stores.team_store.sqlalchemy_store import SqlAlchemyTeamStore
from tests.server.conftest import ControllableMockClient
from tests.server.integration.test_scheduled_tasks_routes import (  # noqa: F401 — autouse fixture
    _build_app,
    _create_body,
    _headers,
    _make_user,
    _register_host,
    _sandbox_deployment,
    _serve,
    _stub_host_workspace_validation,
)

_HOST_ID = "4b653f6031f35d168cc0b37caa1306d1"
_ALICE, _BOB, _CAROL = "alice@example.com", "bob@example.com", "carol@example.com"
_SANDBOX = {"execution_target": "managed_sandbox", "host_id": None, "workspace": None}


@pytest.mark.usefixtures("runtime_init")
async def test_team_members_view_run_and_edit_team_automations(
    db_uri: str, tmp_path: Path, mock_llm: ControllableMockClient
) -> None:
    app = _build_app(db_uri, tmp_path, persistent=True)
    app.state.sandbox_config = _sandbox_deployment()
    for user in (_ALICE, _BOB, _CAROL):
        _make_user(db_uri, user)
    _register_host(app, _HOST_ID, _ALICE)
    async with _serve(app, mock_llm, tmp_path) as client:
        assert (await client.get("/v1/info", headers=_headers())).json()["teams"] is True

        team = await client.post("/v1/teams", json={"name": "Support"}, headers=_headers())
        assert team.status_code == 200, team.text
        team_id = team.json()["id"]
        added = await client.post(
            f"/v1/teams/{team_id}/members", json={"user_id": _BOB}, headers=_headers()
        )
        assert [m["user_id"] for m in added.json()["members"]] == [_ALICE, _BOB]
        # Only the team owner adds members.
        assert (
            await client.post(
                f"/v1/teams/{team_id}/members", json={"user_id": _CAROL}, headers=_headers(_BOB)
            )
        ).status_code == 403

        # Only members file automations under the team, and only to run in a sandbox.
        team_body = _create_body(team_id=team_id, **_SANDBOX)
        refused = await client.post(
            "/v1/scheduled-tasks", json=team_body, headers=_headers(_CAROL)
        )
        assert refused.status_code == 404
        on_host = await client.post(
            "/v1/scheduled-tasks", json=_create_body(team_id=team_id), headers=_headers()
        )
        assert on_host.status_code == 400, on_host.text
        created = await client.post("/v1/scheduled-tasks", json=team_body, headers=_headers())
        assert created.status_code == 200, created.text
        task_id = created.json()["id"]
        assert created.json()["team_id"] == team_id
        # Bob holds a Read grant, so each run's session is shared with him.
        grants, _ = SqlAlchemyPermissionStore(db_uri).list_for_scheduled_task(task_id)
        assert [grant.user_id for grant in grants] == [_BOB]

        [listed_team] = (await client.get("/v1/teams", headers=_headers(_BOB))).json()["teams"]
        assert (listed_team["name"], listed_team["automation_count"]) == ("Support", 1)
        [listed] = (
            await client.get(f"/v1/teams/{team_id}/automations", headers=_headers(_BOB))
        ).json()["scheduled_tasks"]
        assert (listed["id"], listed["viewer_role"]) == (task_id, "runner")

        # A member views and runs it, but can't edit it yet.
        task_url = f"/v1/scheduled-tasks/{task_id}"
        viewed = await client.get(task_url, headers=_headers(_BOB))
        assert viewed.json()["viewer_role"] == "runner"
        run = await client.post(f"{task_url}/run", headers=_headers(_BOB))
        assert run.status_code == 202, run.text
        renamed = {"name": "renamed by bob"}
        assert (
            await client.patch(task_url, json=renamed, headers=_headers(_BOB))
        ).status_code == 403
        # Outsiders don't see it at all.
        assert (await client.get(task_url, headers=_headers(_CAROL))).status_code == 404

        # The owner lets Bob edit; only members can be editors, and only the owner grants.
        assert (
            await client.put(f"{task_url}/editors/{_CAROL}", headers=_headers())
        ).status_code == 400
        granted = await client.put(f"{task_url}/editors/{_BOB}", headers=_headers())
        assert [e["user_id"] for e in granted.json()["editors"]] == [_BOB]
        assert (
            await client.put(f"{task_url}/editors/{_BOB}", headers=_headers(_BOB))
        ).status_code == 403
        edited = await client.patch(task_url, json=renamed, headers=_headers(_BOB))
        assert edited.status_code == 200, edited.text
        assert (edited.json()["name"], edited.json()["owner_user_id"]) == (
            "renamed by bob",
            _ALICE,
        )
        assert edited.json()["viewer_role"] == "editor"
        # Where and how it runs stay the owner's, and it never moves to a host.
        for owner_only in ({"max_cost_usd": 5}, {"name": "cheaper", "permission_mode": "plan"}):
            assert (
                await client.patch(task_url, json=owner_only, headers=_headers(_BOB))
            ).status_code == 403
        assert (await client.get(task_url, headers=_headers())).json()["name"] == "renamed by bob"
        to_host = {"execution_target": "connected_host", "host_id": _HOST_ID}
        assert (await client.patch(task_url, json=to_host, headers=_headers())).status_code == 400
        # Deleting stays the owner's.
        assert (await client.delete(task_url, headers=_headers(_BOB))).status_code == 404

        # A team automation that runs on its owner's host stays the owner's to run and edit.
        on_owner_host = await client.post(
            "/v1/scheduled-tasks", json=_create_body(name="laptop"), headers=_headers()
        )
        host_task_id = on_owner_host.json()["id"]
        SqlAlchemyTeamStore(db_uri).link_automation(team_id, host_task_id)
        await client.put(f"/v1/scheduled-tasks/{host_task_id}/editors/{_BOB}", headers=_headers())
        host_task_url = f"/v1/scheduled-tasks/{host_task_id}"
        assert (
            await client.post(f"{host_task_url}/run", headers=_headers(_BOB))
        ).status_code == 403
        assert (
            await client.patch(host_task_url, json=renamed, headers=_headers(_BOB))
        ).status_code == 403

        # A removed member loses the automation, their edit access and its grant.
        removed = await client.delete(f"/v1/teams/{team_id}/members/{_BOB}", headers=_headers())
        assert [m["user_id"] for m in removed.json()["members"]] == [_ALICE]
        assert (await client.get(task_url, headers=_headers(_BOB))).status_code == 404
        assert (await client.get(f"{task_url}/editors", headers=_headers())).json()[
            "editors"
        ] == []
        grants, _ = SqlAlchemyPermissionStore(db_uri).list_for_scheduled_task(task_id)
        assert grants == []
