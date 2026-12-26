"""accounts

Existing courses keep an empty owner until the first account is registered,
which then takes them over.

Revision ID: f3a9d41c7b26
Revises: e5b7c2d90a14
"""
from alembic import op
import sqlalchemy as sa

revision = "f3a9d41c7b26"
down_revision = "e5b7c2d90a14"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("email", sa.String(254), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("is_admin", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("uq_users_single_admin", "users", ["is_admin"], unique=True,
                    postgresql_where=sa.text("is_admin"))
    op.create_table(
        "login_sessions",
        sa.Column("token_hash", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_login_sessions_user_id", "login_sessions", ["user_id"])
    op.add_column("courses", sa.Column("user_id", sa.Integer(), nullable=True))
    op.create_foreign_key("fk_courses_user_id", "courses", "users", ["user_id"], ["id"], ondelete="CASCADE")
    op.drop_constraint("uq_courses_name", "courses", type_="unique")
    # Two students may use the same course name.
    op.create_unique_constraint("uq_courses_user_id_name", "courses", ["user_id", "name"])


def downgrade() -> None:
    """Fails without changing anything when two accounts use the same course name."""
    op.create_unique_constraint("uq_courses_name", "courses", ["name"])
    op.drop_constraint("uq_courses_user_id_name", "courses", type_="unique")
    op.drop_constraint("fk_courses_user_id", "courses", type_="foreignkey")
    op.drop_column("courses", "user_id")
    op.drop_table("login_sessions")
    op.drop_table("users")
