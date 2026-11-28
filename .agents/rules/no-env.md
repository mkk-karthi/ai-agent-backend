# Environment Files & .env.example Rule

- **ALWAYS maintain `.env.example`**: Whenever introducing, changing, or using any environment variables, you **MUST** add/update them in `.env.example` with clear documentation, comments, and placeholder values.
- **DO NOT use or update `.env` file**: Relying on or updating only `.env` is strictly prohibited. `.env.example` is the source of truth for repository environment configuration.
- **Do NOT expose `.env` files**: Under no circumstances should agent tools leak, dump, or commit `.env` files containing live secrets, keys, or credentials.
- When assisting users with setup, instruct them to copy `.env.example` to `.env` and fill in their secrets manually.
