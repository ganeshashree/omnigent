"""add teams tables

Revision ID: a7e2c9d41b35
Revises: 2f989bb985f7
Create Date: 2026-12-08 00:00:00.000000

Adds ``teams``, ``team_members``, ``team_automations`` and
``team_automation_editors``. A team groups users; automations filed under a team
can be viewed and run by its members, and edited by their owner and the members
the owner lets edit them.

Additive and unused by earlier releases. To roll back, downgrade to
``2f989bb985f7`` with a build that knows this revision; the downgrade drops the
tables and every team in them.

There are no foreign-key constraints (schema Rule R032).
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from omnigent.db.db_models import Uuid16

revision: str = "a7e2c9d41b35"
down_revision: str | None = "2f989bb985f7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create the team tables."""
    op.create_table(
        "teams",
        sa.Column("workspace_id", sa.BigInteger(), nullable=False),
        sa.Column("id", Uuid16(), nullable=False),
        sa.Column("name", sa.String(256), nullable=False),
        sa.Column("description", sa.String(1024), nullable=True),
        sa.Column("created_by", sa.String(128), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("workspace_id", "id"),
    )
    op.create_table(
        "team_members",
        sa.Column("workspace_id", sa.BigInteger(), nullable=False),
        sa.Column("team_id", Uuid16(), nullable=False),
        sa.Column("user_id", sa.String(128), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("added_by", sa.String(128), nullable=False),
        sa.Column("added_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("workspace_id", "team_id", "user_id"),
    )
    op.create_index(
        "ix_team_members_user_id",
        "team_members",
        ["workspace_id", "user_id", "team_id"],
        unique=False,
    )
    op.create_table(
        "team_automations",
        sa.Column("workspace_id", sa.BigInteger(), nullable=False),
        sa.Column("scheduled_task_id", Uuid16(), nullable=False),
        sa.Column("team_id", Uuid16(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("workspace_id", "scheduled_task_id"),
    )
    op.create_index(
        "ix_team_automations_team_id",
        "team_automations",
        ["workspace_id", "team_id", "scheduled_task_id"],
        unique=False,
    )
    op.create_table(
        "team_automation_editors",
        sa.Column("workspace_id", sa.BigInteger(), nullable=False),
        sa.Column("scheduled_task_id", Uuid16(), nullable=False),
        sa.Column("user_id", sa.String(128), nullable=False),
        sa.Column("granted_by", sa.String(128), nullable=False),
        sa.Column("granted_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("workspace_id", "scheduled_task_id", "user_id"),
    )


def downgrade() -> None:
    """Drop the team tables."""
    op.drop_table("team_automation_editors")
    op.drop_index("ix_team_automations_team_id", table_name="team_automations")
    op.drop_table("team_automations")
    op.drop_index("ix_team_members_user_id", table_name="team_members")
    op.drop_table("team_members")
    op.drop_table("teams")
