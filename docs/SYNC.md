# Saving without erasing another device's work

The server merges, and keeps what a save displaces for 30 days. **Version**: one kept state. `rev`: its random ID. **Base**:
the version a save was made from, or none. Missing means deleted only if the base had it. **Clash**: both changed the same.

## Whose page a request comes from: for every address
A request says whose page it comes from: **`X-Transforma-Person: <user ID>`**. When somebody else is signed in, the server
answers `409 { "error", "code": "OTHER_ACCOUNT" }`, also to loading and signing out, and does nothing else. Keep the work
and load the page again. New clients always send it. No effect when signing in or signed out. Without it only three differ,
which send or store something for the Coach: `POST /api/coach/plan`, `/api/coach/review` and `/api/coach/pending/resolve`
answer `426 { "error", "code": "RELOAD" }`, and nothing is stored, counted or sent to a provider.

## GET /api/data?base=<rev the client has>
```
200 { "state": {..., "_rev": "<rev>"} | null, "rev": "<rev>" | null, "owner": "<ID>", "baseKnown": bool, "baseOld": bool }
```
- **`baseKnown`**: `base` is still kept. Join from the last answered state (`from` in 3 below).
- **`baseOld`**: dropped for its age, number or size, but `state` was made from it. Nothing unsent: take `state`. Else join
  from `null`: then nothing counts as deleted, and what only one side has stays, also what another device deleted.
- **Neither**, or no `baseOld` in the answer: no `base`, or an unknown one (restored backup, file from elsewhere, `purge`).
  Always join from `null`: `state` may lack work the client has seen, but nobody deleted it.
- Assigned results are added, also to an empty profile (`rev` null). `active`, the workout in progress, is never in it. The
  server is new only if **the answer received now** has a top-level `rev`, not `state._rev`.

## PUT /api/data/merge, new clients
An address of its own: an older image answers 404, and never stores a copy meant to be merged as if it were everything.
```
{ "op": "<16-64 of A-Z a-z 0-9 _ ->", "owner": "<user ID>", "base": "<rev>" | null, "state": {...}, "replace": true? }
200 { "ok": true, "rev": "<rev>", "ts": 1, "owner": "<user ID>", "state": {..., "_rev": "<rev>"},
      "clashes": [{ "list", "id", "kept", "other" }], "moreClashes": 0, "repeat": true? }
```
- `op` is random and new for every save, and the same when that save is sent again. **Repeat:** a known one changes
  nothing; back come the first clashes, the state and `rev` of now. Known for 30 days, the latest 500, at most 2 MB.
- `clashes`: at most 100 and 200 KB, `moreClashes` counts the rest. `list` is `workouts`, `routines`, `customEx`,
  `bodyweight`, `week`, `dayPlan`, `reminder`, `coach` or `settings`. `kept` is in the state, `other` is kept 30 days.
- `program`, a started ready-made plan, is one value. If two devices have different ones, or other training days for the
  same one, the later one wins with its days, and that is no clash. Own workouts on other days are joined day by day; on
  a day the plan needs they wait in `program.before`. The other plan's workouts go, finished ones stay. The day of a
  workout deleted from a running plan stays in `week` and is a rest day, so the others keep their days.
- `replace: true` (reset, restoring a backup): the profile becomes exactly `state`. Needs `base` to be the current `rev`.

| Error | `code` | Meaning, and what the client does |
|---|---|---|
| 401 | | signed out |
| 404 | | an older image. Nothing was saved. GET again, and see 5 below |
| 409 | `OTHER_ACCOUNT` | header, `owner` or `base` is of somebody else. Nothing read or written. Never retry |
| 409 | `CHANGED` + `rev` | `replace` on an older version. GET, ask the person again, use a new `op` |
| 413 | `TOO_LARGE` | request over 6,000,000 bytes, or profile over 5,000,000 (maybe HTML from nginx: use the status) |
| 426 | `RELOAD` | `PUT /api/data`: the new server is back, GET again. Coach: the header is missing |
| 422 | `INVALID`, `OP_REUSED` | wrong shape, over 20,000 entries in a list; an `op` known with other bytes. Never retry |
| 429, 503 | `TOO_MANY`, `BUSY` | over 120 saves or 120 loads a minute; locked. Wait `Retry-After`, same body |
| 507, 500 | `DISK_FULL`, `NOT_SAVED` | nothing changed. Send the same body later |
| 500 | `UNCONFIRMED` | may be saved. Send the same body. The same for no answer and any other 5xx |

## What a new client does
1. One save at a time. Write the exact body to disk before sending; send that body until it is answered.
2. After 200, with `sent` the state in that body and `now` the local one: `now = mergeStates(sent, now, answer.state)`,
   base = `answer.rev`, remove the body, show the clashes. If `now` still differs from the answer: next save, new `op`.
3. GET with nothing waiting: join with `mergeStates(from, now, state)`, see GET above for `from`; base = `rev`.
4. Keep your own `active`. `mergeStates` closes it if the answer has it as a finished workout; other sets are a clash.
5. No top-level `rev`, or 404: the older image. Put the waiting body away, its work is in `now`: GET, merge, and
   `PUT /api/data` as before. 6. A backup file leaves `_rev` out, and an imported one ignores it.

## PUT /api/data, pages from before this
Always `426 { "error", "code": "RELOAD" }`; the profile is never changed. **A page left open stops syncing until it is
reloaded; then the new page sends its work.** Signing out there deletes its data, so what it sent is on disk before the 426
(else 507 or 500) if the profile lacks any. Errors as above, and 422 with `op`, `owner`, `base` or `replace`. Coach data and
`active` are left out: **signing out loses a workout in progress only there.** **Whose is it?** Only a `_rev` proves it; the
same workouts are a hint. No client or normal restore gets such a copy.

## What is kept, per person, never shared (`coaching.sqlite`)
- **Versions**, only used as bases: the latest 500, at most 8 MB compressed, up to 30 days after being replaced.
  Then only the ID stays, for `baseOld`: the latest 100,000 (12 MB, years of saves), until an outside change or `purge`.
- **Displaced**: what a save removed or overwrote here; what was sent, differs from its base and is not in the result (the
  losing side of each clash too). All of the earlier state if a replacement or an outside change lacks any of it; before
  `restore --replace` always. **At most 10 MB compressed (about 170 whole copies of 600 workouts), then the oldest go.**
- **Copies of old pages**: with a fixed ID. One goes earlier only if another from the same signed-in browser, with the same
  proven account, has all its records with their contents and the routines in the same order, whichever came first. 10 MB of
  their own for each account they are kept under; when full: 507, none dropped.
- **Coach consent**: withdrawing it or `POST /api/coach/forget` stores the time (the later of the server's and the
  withdrawn `agreedAt`). A consent not agreed after that is dropped in every save, restore and answer. A job belongs to
  the consent it began under: agreeing again does not revive it. **While there is no consent, Coach data is only in the
  profile itself**, in no version, copy, clash or receipt. A phone whose clock is behind has to wait before agreeing again.

## Writing
One lock (`state-lock.sqlite`, also between processes) covers every load, save and command. The file stays the truth.
1. Commit: displaced copies, the new version, the `op`, and the hash of the new file, all marked **pending**.
2. Temporary file, flush, rename, flush the folder. 3. Mark it done. Only then is a save answered with 200.

The next access looks at the file. **It is the pending one**: finish. **The last finished one**: that save never happened
and nobody was told; its copies, `op` and withdrawn consent are undone. **Neither**: the pending state is displaced whole.
A file from elsewhere (old image, restored folder) is an **outside change**: a new version. All earlier ones, their
IDs and all `op`s are void: it may lack what clients have seen. A missing or damaged file is rebuilt from the last finished
version (never thinned out), else it is empty. **A copy of a damaged file** is kept unchanged if a Coach consent shows in it
or that version, or it has no letters; else only its whole known parts. A readable `"consent": null` is withdrawn. The log
says which. Forget removes the copy. Assigned results are in the file for Coach, but are no change; other sets sent for one
are a clash.

## For the owner
`docker compose exec api node state/history.js` + `list` (people, and each copy of an old page), `list <id>`,
`show <id> <n>`, `restore <id> <n>` (adds what is missing; `--record <list>:<id>` puts one back over the present one;
`--replace` everything), `purge <id>` (all copies; `--all` also the profile). Backups of `deploy.sh` are not purged.
**Copies are kept for 30 days** (`KEEP_DAYS`); `list <id>` says until when. The time starts again if an old page sends the
same work or part of it, or a save displaces exactly the same content again. **To delete earlier:** `purge <id>`.
**A copy of an old page:** `restore <id> <n>` only shows its days and exercises, every account with the same workouts and
how many, and how many are in no profile. Ask the person, then `restore <id> <n> --owner <person>`, anybody unless its
`_rev` is of another account. `purge` lists copies whose owner is not certain, also those under other accounts that match
only this person, and deletes nothing, unless a profile that stays has all of them. To go on: repeat with `--old-pages`.
**Deleting a profile: disable the account on the admin page first, then `purge <id> --all`**, which refuses otherwise:
a signed-in device would send everything again. If it is enabled again, its devices may bring their own copy back.
**Rolling back:** the old image replaces the whole file with every save. What is overwritten then **cannot be recovered**.
**nginx:** `web/nginx.conf` allows 6 MB for `/api/`. Another proxy in front needs that too: the default is often 1 MB.
