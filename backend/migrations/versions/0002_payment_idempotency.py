"""Add payment request idempotency fields.

Revision ID: 0002_payment_idempotency
Revises: 0001_initial
"""

import sqlalchemy as sa
from alembic import op

revision = "0002_payment_idempotency"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    columns = {column["name"] for column in inspector.get_columns("payments")}
    if "idempotency_key" not in columns:
        op.add_column("payments", sa.Column("idempotency_key", sa.String(length=80), nullable=True))
    if "request_fingerprint" not in columns:
        op.add_column("payments", sa.Column("request_fingerprint", sa.String(length=64), nullable=True))

    indexes = {index["name"] for index in inspector.get_indexes("payments")}
    if "uq_payments_idempotency_key" not in indexes:
        op.create_index("uq_payments_idempotency_key", "payments", ["idempotency_key"], unique=True)


def downgrade():
    inspector = sa.inspect(op.get_bind())
    indexes = {index["name"] for index in inspector.get_indexes("payments")}
    if "uq_payments_idempotency_key" in indexes:
        op.drop_index("uq_payments_idempotency_key", table_name="payments")
    columns = {column["name"] for column in inspector.get_columns("payments")}
    if "request_fingerprint" in columns:
        op.drop_column("payments", "request_fingerprint")
    if "idempotency_key" in columns:
        op.drop_column("payments", "idempotency_key")
