"""Add durable business IDs and provider request counts."""
from alembic import op
import sqlalchemy as sa


revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("companies", sa.Column("business_key", sa.String(200), nullable=True))
    op.create_index("ix_companies_business_key", "companies", ["business_key"])
    op.add_column("usage_entries", sa.Column("request_count", sa.Integer(), nullable=False, server_default="1"))


def downgrade():
    op.drop_column("usage_entries", "request_count")
    op.drop_index("ix_companies_business_key", table_name="companies")
    op.drop_column("companies", "business_key")
