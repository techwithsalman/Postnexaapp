# PostNexa — Agent & Engineering Guidelines

This document establishes the permanent operational and development rules for AI coding assistants and developers contributing to the **PostNexa** application repository (`Postnexaapp`).

---

## 1. Product Identity

- **Official Product Name:** **PostNexa**
- **Parent Developer Brand:** Tech With Salman (*Attribution: "Developed by Tech With Salman"*)
- **Repository URL:** `https://github.com/techwithsalman/Postnexaapp.git`
- **Visibility:** **PRIVATE**
- **Default Branch:** `main`

---

## 2. Core Engineering Principles

1. **Functional Integrity & Backward Compatibility:**
   - Always preserve all existing working functionality, API routes, database structures, and third-party integrations.
   - Do not delete features, remove endpoints, or rewrite working business logic without explicit user instructions.
   - Run type-checks and regression tests before committing changes.

2. **Automated Commit & Push Workflow:**
   - For all future successfully tested and verified development tasks, automatically stage, commit, and push changes to `origin/main`.
   - Write clear, standard semantic commit messages (e.g., `feat: ...`, `fix: ...`, `refactor: ...`, `chore: ...`).

3. **Git & Deployment Safety:**
   - **Never force-push (`git push --force`)** or overwrite repository history.
   - Keep the application repository (`Postnexaapp`) strictly isolated from the marketing website repository (`postnexa-website`).
   - **Never deploy to production automatically** without explicit user review and approval.
   - Never modify live production databases or production environment variables without explicit consent.

4. **Security & Secrets Exclusion:**
   - Never commit or upload `.env` files, API keys, OAuth client secrets, private keys, database credentials, access tokens, production databases (`*.db`, `*.sqlite`), or sensitive backups.
   - Strictly maintain `.gitignore` rules to keep the working tree clean and secure.
   - Ensure `.env.example` contains only sanitized placeholder keys.
