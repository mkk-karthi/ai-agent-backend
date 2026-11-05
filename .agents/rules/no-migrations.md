# Database Migration Rule

- **Do NOT run database migrations**: Under no circumstances should agent tools execute database migration commands (such as `npm run prisma:migrate`, `npx prisma migrate dev`, `npx prisma migrate deploy`, or equivalent direct database DDL executions).
- **Schema & Generation Only**: Agents may update Prisma schema models (`prisma/models/*.prisma`) and run `npm run prisma:generate` to regenerate TypeScript types, but must leave applying or deploying database migrations to the user.
