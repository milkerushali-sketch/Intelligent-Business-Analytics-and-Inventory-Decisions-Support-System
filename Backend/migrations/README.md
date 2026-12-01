# Database migrations

Apply migrations from the `Backend` directory with `npm run db:migrate`.
Migration files are applied in filename order, each in its own transaction, and
recorded in `backend_schema_migrations`. Applied migration checksums are
verified; do not edit a migration after it has been applied. Add a new numbered
migration for later schema changes.

There is intentionally no automatic down-migration: dropping these core tables
would destroy business data. Prefer a forward migration to correct a schema
change. For a disposable, confirmed-empty development database only, restore a
backup or manually remove the objects created by the migration in dependency
order after verifying the target database. Never use rollback instructions
against a database containing data.
