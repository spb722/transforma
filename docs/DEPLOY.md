# Deploys

How code gets from a pull request to the live server.

## The flow

1. Open a pull request. GitHub runs the tests (`.github/workflows/test.yml`): frontend tests,
   build and translations, API tests, and a test build of the API image.
2. `main` is protected: the PR can only be merged when those checks pass.
3. Merging to `main` starts **Build and deploy** (`.github/workflows/docker-publish.yml`):
   it runs the tests again, builds the `api` and `web` images, and tags each one with the
   commit SHA (and `latest`).
4. GitHub then logs into the server over SSH and runs `scripts/deploy.sh <sha>`, which:
   - backs up `./data` to `~/transforma-backups` (the newest 10 are kept)
   - checks out that commit's `docker-compose.yml` and pulls its images
   - restarts the app and waits up to 120 seconds for `/api/health` to answer
   - **healthy:** keeps the new version. **Not healthy:** puts the previous commit and images
     back on its own, and the GitHub run turns red.

Deploys run one at a time. A second merge waits for the first deploy to finish.

## Going back to an older version by hand

GitHub → **Actions** → **Build and deploy** → **Run workflow** → paste the full commit SHA of the
version you want into **version** → **Run workflow**. That skips the tests and the build and
deploys the images already built for that commit. Only commits built by this workflow have
images to go back to.

Going back restores the code, not the data. If a bad version damaged data, restore one of the
backups in `~/transforma-backups` by hand.

## Server setup it relies on

- The app lives in `~/transforma` (a git clone of this repo) with its `.env` next to
  `docker-compose.yml`.
- GitHub secrets: `SSH_HOST`, `SSH_USER`, `SSH_KEY` (a private key whose public half is in the
  server user's `~/.ssh/authorized_keys`) and `SSH_KNOWN_HOSTS` (the server's host keys, so
  GitHub checks it is talking to the right machine).
- The deploy user can run `docker` and has password-free `sudo` (the backup needs it, because
  the data files belong to root).
- Room for two versions of the images: the API image alone is about 2 GB, and the previous
  version stays on disk for a quick rollback. Plan for at least 3 GB free. The script downloads
  the new images before it changes anything, so a full disk stops the deploy and leaves the
  running version untouched.

## Running it by hand on the server

```
cd ~/transforma && bash scripts/deploy.sh <full-commit-sha>
```
