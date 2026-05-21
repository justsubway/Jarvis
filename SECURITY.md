# Security

## Before publishing to GitHub

1. **Never commit `.env`** — it is listed in `.gitignore`. Use `.env.example` as the template only.
2. **Rotate keys** if `.env` was ever committed, shared in a screenshot, or pasted into a chat. Revoke and recreate:
   - OpenAI API key
   - Tavily API key
   - ElevenLabs API key (if used)
   - Google OAuth client secret (if configured)
3. Run `git status` and confirm `.env` does not appear under “Changes to be committed”.
4. Optional: `git log -p --all -S 'sk-'` after your first commit to verify no keys slipped into history.

## Where secrets live

| Location | Notes |
|----------|--------|
| `.env` (project root) | Dev overrides; **gitignored** |
| `~/Library/Application Support/jarvis/` (macOS) | electron-store settings, SQLite DB, wake models — **not in the repo** |
| Source code | Keys are read via `getOpenAIApiKey()` etc. from env or store — no hardcoded secrets |

## Reporting issues

If you find a credential in the repository, rotate the key immediately and open a private issue (or email the maintainer) rather than posting the secret in public.
