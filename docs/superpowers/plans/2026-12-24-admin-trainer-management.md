# Admin login and trainer management: design and plan

**Goal:** the operator signs in at `#/admin` with a username and password, searches members by
name or ID, and makes someone a trainer or a normal user again, with no `.env` edit or restart.

## Decisions

- **Login:** `ADMIN_USERNAME` and `ADMIN_PASSWORD` from the environment. Either one empty means
  password login is off. No default value in the repo (it is public). Passkey admins
  (`ADMIN_UIDS`) keep working.
- **Session:** a separate signed cookie, 12 hours, `HttpOnly`, `SameSite=Strict`, sent only to
  `/api/admin`. Changing the username or password ends every admin session.
- **Guessing:** 10 login attempts per 10 minutes per address. Behind the bundled nginx all
  visitors share one address, so the limit is instance-wide. Passkey admins are unaffected.
- **Trainer list:** `trainers` in `data/db.json`. Until that list has been saved once, it is
  filled from `TRAINER_UIDS`. After that the admin page is the only authority.
- **Removing a trainer:** access to client data and pending invitations stops at once. Clients
  keep their plans, relationships are kept, and switching the trainer back on restores access.

## Approaches considered

| Approach | Trade-off |
| --- | --- |
| **Separate admin session (picked)** | Small extra cookie; keeps the operator out of the member list |
| Passkey admin only | No new login, but not the username and password that was asked for |
| Hidden "admin" member account | Reuses sessions, but pollutes members and mixes personal data with operator access |

## Tasks

- [x] API: `GET /api/admin/session`, `POST /api/admin/login`, `POST /api/admin/logout`
- [x] API: `POST /api/admin/user/trainer` `{ id, trainer }`; `trainer` and `clients` on user rows
- [x] API: trainer check on relationship access, plan publish/remove and invitations
- [x] App: login form on `#/admin`, search by name or ID, All/Trainers/Members filter, switch
- [x] Tests: `api/test/admin.test.js` (real server), `frontend/src/lib/admin-users.test.js`
- [x] `.env.example`, `README.md`, `SECURITY.md`, `docs/SELF_HOSTING.md`, dev and e2e scripts
