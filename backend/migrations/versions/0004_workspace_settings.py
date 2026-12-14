"""Persist workspace settings."""

from alembic import op
import sqlalchemy as sa


revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "workspace_settings",
        sa.Column("name", sa.String(80), primary_key=True),
        sa.Column("value", sa.String(160), nullable=False),
    )


def downgrade():
    op.drop_table("workspace_settings")
