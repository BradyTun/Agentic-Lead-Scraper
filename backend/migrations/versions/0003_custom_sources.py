"""Persist public website sources."""
from alembic import op
import sqlalchemy as sa


revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("custom_sources",
                    sa.Column("id", sa.String(36), primary_key=True),
                    sa.Column("name", sa.String(160), nullable=False),
                    sa.Column("url", sa.String(2048), nullable=False, unique=True),
                    sa.Column("listing_class", sa.String(80), nullable=True),
                    sa.Column("created_at", sa.Float(), nullable=False))


def downgrade():
    op.drop_table("custom_sources")
