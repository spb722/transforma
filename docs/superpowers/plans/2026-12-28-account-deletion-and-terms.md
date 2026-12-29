# Deleting an account, privacy policy, terms

**Goal:** everybody can delete their own account, in the website and in the app, and can read what
the service does with their data before and after they join.

## Decisions

- **Deleting is confirmed with the passkey**, not only with the sign-in. The server deletes at once.
- **Order:** coaching records, then the saved profile, then the member file. If something stops in
  between, the account still exists and the person can try again. Every step can be repeated.
- **A client deletes:** everything of the coaching goes, payments included. (Changed on 2026-12-29:
  a trainer cannot open them once coaching has ended, so keeping them helped nobody.)
- **A trainer deletes:** coaching ends for their clients. Clients keep their own workouts, plans,
  check-ins and payments; the trainer in them becomes a random ID. Templates, invitations, profile
  and contact data go.
- **An account that is an admin** through `ADMIN_UIDS` is refused: the role has to go first.
- **Lost passkey:** the admin page can delete an account too, after typing its name.
- **A new table must not be forgotten:** a test fills everything, deletes, and searches every table
  and file for the person. It also fails when a table is added that it does not know.
- **Pages:** `/privacy`, `/terms` and `/delete-account` come from the API as plain HTML, so they work
  without JavaScript and the website and the app show the same text. In English only.
- **Who runs the service** is in `.env` (`OPERATOR_NAME`, `OPERATOR_EMAIL`, `OPERATOR_HOSTING`).
  Without name and email there are no terms: the pages say so and nobody is asked to agree.
- **Agreement:** the date of the texts is their version. Sign-up has a box; members who have not
  agreed to this version see it once, never during a workout. Older apps go on working.

## Server

- `api/account.js`: `accountService({...}).remove(userId)`
- `api/legal.js`: the texts, `legalService(env)` -> `{ version, page(name) }`
- `POST /api/account/delete/options` -> `{ cid, options }`; `POST /api/account/delete` `{ cid, credential }`
- `POST /api/agree` `{ version }`; `agreed` in `POST /api/register/options`; `user.agreed` in every answer with a user
- `GET /api/config` -> `terms: "<version>"`
- `POST /api/admin/user/delete` `{ id, name }`
- `readBody` refuses with 401 when the account went away while the request was on its way

## Website and app

- Settings: "Delete my account", "Privacy policy", "Terms of use"
- Website `/#/delete-account`, also for people who only use the app
- The box in "Create your profile", and the question for members
- App: no permissions that are not used (`android.blockedPermissions`)
