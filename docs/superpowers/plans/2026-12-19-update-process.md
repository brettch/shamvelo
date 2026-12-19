# Shamvelo Update Process — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One command — `just update` — that upgrades mise tools, npm dependencies and the Dockerfile node pin, verifies with lint + tests, deploys to Cloud Run after a confirmation prompt, and commits + pushes; failed steps are handed over to an agent session to fix.

**Architecture:** A root `justfile` holds four standalone recipes (`update`, `update-deps`, `check`, `deploy`); `scripts/update.sh` is a thin orchestrator that runs the recipes in order with pre-flight checks, tee'd logs, a deploy confirmation, and jobs-style failure handover. No state machine: a failed run is fixed in place (agent handover) or discarded and redone.

**Tech Stack:** bash (3.2-compatible, macOS), just, mise, npm, gcloud CLI.

**Spec:** the approved design from the 2026-12-16 conversation (no spec file; its decisions are embedded below as Global Constraints).

## Global Constraints

- Recipe names exactly: `update`, `update-deps`, `check`, `deploy`. Script env vars exactly: `UPDATE_AGENT` (`opencode`|`claude`, default `opencode`), `UPDATE_MAX_HANDOVERS` (default `5`), `UPDATE_NO_HANDOVER=1`.
- The four files the update touches and the commit stages: `.mise.toml`, `app/package.json`, `app/package-lock.json`, `app/Dockerfile`. Never stage anything else (the repo has untracked files: `jobs/`, `CLAUDE.md`, `prompts.md`, `firebase-config.js`).
- `app/` is npm with exact pins — deps bump via `npm-check-updates -u` (`npm update` is a no-op against exact pins).
- The deploy command's flags must stay byte-identical to README.md lines 167–179.
- Commit messages: repo style — imperative, sentence case, no prefix, no period, **no Co-Authored-By trailer**.
- Do not edit `app/src/strava/` or `app/openapi/` (generated).
- Bash 3.2-compatible (macOS system bash): no `mapfile`, no associative arrays, no `${x,,}`.
- State lives in `.update-state/` (repo root), gitignored.

## Review Focus

Most-likely-to-bite inputs, each pinned to a test in its owning task:

1. **Node drift:** after `mise upgrade --bump`, `mise list --current --json node` must return the *new* version, or the Dockerfile pins a stale node. → Task 1 step 5 tests the sed against a copy; Task 5 reviews the real diff.
2. **Staging creep:** the update commit must contain only the four files, never untracked files. → Task 5 checks `git show --stat HEAD`.
3. **Dirty-tree mixing:** pre-flight must refuse when tracked files are modified, or a user's WIP ships as "Update tools and dependencies". → Task 2 step 6.
4. **No-terminal runs** (agent Bash tool): must refuse at pre-flight unless `UPDATE_NO_HANDOVER=1`; steps must never hang on a prompt (stdin `/dev/null`). → Task 2 step 7, Task 3 step 4.
5. **Missing `app/.env`:** must fail at pre-flight with a clear message, not inside `gcloud`. → Task 2 step 6.

---

### Task 1: justfile recipes + npm-check-updates dev dependency

**Files:**
- Create: `justfile` (repo root)
- Modify: `app/package.json` (devDependencies), `app/package-lock.json`

**Interfaces:**
- Produces: just recipes `update-deps`, `check`, `deploy`, `default`; Task 2's script invokes `mise exec -- just update-deps|check|deploy`.

- [ ] **Step 1: Create `justfile`** with exactly these recipes (deploy flags verbatim from README):

```just
# List out all available commands
default:
    @just --list

# Update mise tools, npm dependencies and the Dockerfile node pin
update-deps:
    #!/usr/bin/env bash
    set -euo pipefail
    mise upgrade --bump
    cd app
    npx npm-check-updates -u
    npm install
    node_version=$(mise list --current --json node | jq -r '.[0].version')
    sed -i.bak "s/node:[0-9][0-9.]*-alpine/node:${node_version}-alpine/" Dockerfile && rm -f Dockerfile.bak

# Lint and run the tests (the test script builds first)
check:
    cd app && npm run lint && npm test

# Deploy to Cloud Run from the local source tree
deploy:
    #!/usr/bin/env bash
    set -euo pipefail
    cd app
    source .env
    gcloud run deploy shamvelo \
      --source . \
      --region australia-southeast1 \
      --memory 1Gi \
      --cpu 1 \
      --timeout 300 \
      --set-env-vars "TZ=${TZ},DATABASE_ID=${DATABASE_ID},STRAVA_REDIRECT_URI=${STRAVA_REDIRECT_URI},FIREBASE_API_KEY=${FIREBASE_API_KEY},FIREBASE_AUTH_DOMAIN=${FIREBASE_AUTH_DOMAIN},FIREBASE_PROJECT_ID=${FIREBASE_PROJECT_ID},CLOUD_TASKS_QUEUE=${CLOUD_TASKS_QUEUE},CLOUD_TASKS_LOCATION=${CLOUD_TASKS_LOCATION},CLOUD_TASKS_SERVICE_URL=${CLOUD_TASKS_SERVICE_URL}" \
      --update-secrets "STRAVA_CLIENT_ID=strava-client-id:latest,STRAVA_CLIENT_SECRET=strava-client-secret:latest,TASKS_AUTH_TOKEN=tasks-auth-token:latest" \
      --allow-unauthenticated
```

Note: in `update-deps` the recipe has `cd app` first, so the `rm -f` target is `Dockerfile.bak` (relative to app/), and `sed` edits `Dockerfile` (relative to app/). Keep that consistent.

- [ ] **Step 2: Add `npm-check-updates` to `app/package.json` devDependencies**, then run `cd app && npm install` to update the lockfile. Use the latest version.
- [ ] **Step 3: Verify listing:** run `just --list`. Expected: `default`, `update-deps`, `check`, `deploy` shown with their comments.
- [ ] **Step 4: Verify check recipe:** run `just check`. Expected: exit 0 (lint, build, jest all pass).
- [ ] **Step 5: Verify the Dockerfile sed safely (no real mutation):** copy `app/Dockerfile` to a temp file and run the sed pattern with the current mise node version (`$(mise list --current --json node | jq -r '.[0].version')`) against the copy — expected: diff empty (versions already match). Then run it against the copy with a fake version `99.0.0` — expected: exactly the two `node:` lines change, alpine suffix untouched. Delete the copies.
- [ ] **Step 6: Commit**

```bash
git add justfile app/package.json app/package-lock.json
git commit -m "Add justfile recipes for updating deps, checking and deploying"
```

---

### Task 2: `scripts/update.sh` core flow + `update` recipe + gitignore

**Files:**
- Create: `scripts/update.sh` (executable)
- Modify: `justfile` (add `update` recipe), `.gitignore` (add `.update-state/`)

**Interfaces:**
- Consumes: recipes `update-deps`, `check`, `deploy` (Task 1).
- Produces: script functions used by Task 3: `log MSG`, `die MSG`, `preflight`, `run_step NAME CMD...`, `write_failure_file STEP CODE LOGFILE` (prints the file path), `handle_failure STEP CODE LOGFILE` (Task 2: writes failure file, dies; Task 3 extends it). `UPDATE_NO_HANDOVER=1` disables handover expectations.

- [ ] **Step 1: Write `scripts/update.sh`** with this exact structure (bodies are the implementer's):

```
#!/usr/bin/env bash
set -euo pipefail
ROOT = directory of the script's parent (resolve via BASH_SOURCE + realpath; cd there, so it works from any cwd)
STATE_DIR = $ROOT/.update-state
FILES = ".mise.toml app/package.json app/package-lock.json app/Dockerfile"   # the four files, for messages

preflight (runs before anything mutates; order matters):
  1. tools: git, just, mise, jq on PATH — die with named missing tool
  2. branch: current branch equals origin's HEAD branch
     (git symbolic-ref --short -q refs/remotes/origin/HEAD, fallback: main) — die otherwise
  3. clean: no modified/staged tracked files (git diff --quiet && git diff --cached --quiet;
     untracked files are fine) — die otherwise, naming the dirty files
  4. git pull --ff-only — fail loudly if diverged
  5. app/.env exists — die "app/.env is missing" otherwise
  6. unless UPDATE_NO_HANDOVER=1: agent binary (UPDATE_AGENT, default opencode) on PATH
     AND stdin+stdout are terminals ([ -t 0 ] && [ -t 1 ]) — die otherwise, mentioning
     UPDATE_NO_HANDOVER=1 for agent-driven runs

run_step NAME CMD...:
  - runs CMD in a subshell with stdin </dev/null, output 2>&1 | tee "$STATE_DIR/step-NAME.log" >&2
  - captures the subshell exit code via a rc file (jobs' run_step pattern: the status is
    written inside the piped group to a file, never PIPESTATUS)
  - on success: return 0
  - on failure: call handle_failure NAME CODE LOGFILE

main:
  preflight
  run_step update-deps  mise exec -- just update-deps
  run_step check        mise exec -- just check
  print a one-line summary of what check verified, then ask on the terminal:
      "Deploy to production now? [y/N]"   (read one line; only y/yes proceeds)
  - if no: print guidance and exit 0:
      "Updates applied locally but not deployed. Either run `just deploy` then commit and
       push the four files, or discard with
       `git checkout -- .mise.toml app/package.json app/package-lock.json app/Dockerfile`
       and re-run `just update`."
  - if yes:
      run_step deploy  mise exec -- just deploy
      run_step commit  <inline: git add the four files; then `git diff --cached --quiet || git commit -m "Update tools and dependencies"`; if a commit happened, `git push`; if nothing changed, print "No version changes to commit.">
  final line: success summary
```

- [ ] **Step 2:** `chmod +x scripts/update.sh`
- [ ] **Step 3: Add the `update` recipe to `justfile`** (place it directly under `default`):

```just
# Run the full update process: update deps, check, confirm, deploy, commit and push
update:
    scripts/update.sh
```

- [ ] **Step 4: Add `.update-state/` to `.gitignore`**
- [ ] **Step 5: Syntax check:** `bash -n scripts/update.sh`. Expected: no output. If `shellcheck` is installed, run it too — expected: no errors (warnings about sourcing are acceptable).
- [ ] **Step 6: Verify pre-flight refusals (no mutation):**
  - dirty: `printf '\n' >> .mise.toml && scripts/update.sh; echo "exit=$?"` → expected: refusal naming `.mise.toml`, nonzero exit, and `git checkout -- .mise.toml` restores.
  - missing .env: `mv app/.env app/.env.bak && scripts/update.sh </dev/null; echo "exit=$?"; mv app/.env.bak app/.env` → expected: dies on the terminal check first (order above), then after restoring, rerun with `.env` missing shows the .env message. (Do both; the second one is the .env check.)
  - no-terminal: `scripts/update.sh </dev/null` (clean tree, .env present) → expected: pre-flight dies mentioning no terminal and `UPDATE_NO_HANDOVER=1`, before any step runs.
- [ ] **Step 7: Commit**

```bash
git add scripts/update.sh justfile .gitignore
git commit -m "Add update orchestrator script and update recipe"
```

---

### Task 3: failure handover

**Files:**
- Modify: `scripts/update.sh` (extend `handle_failure`; add `handover`, `launch_agent`, `confirm_handover`)

**Interfaces:**
- Consumes: Task 2's `run_step`/`handle_failure` hook point.
- Produces: env vars `UPDATE_AGENT` (default `opencode`), `UPDATE_MAX_HANDOVERS` (default 5); failure files `.update-state/failure-<step>.md`.

- [ ] **Step 1: Extend `write_failure_file STEP CODE LOGFILE`** to write `.update-state/failure-<step>.md` containing: step name, exit code, timestamp, full log path, last 80 lines of the log in a fenced block, `git status --short` output, and the exact redo command:
  `git checkout -- .mise.toml app/package.json app/package-lock.json app/Dockerfile`
  (with the note: then re-run `just update`). Print the file path.
- [ ] **Step 2: Implement `handle_failure STEP CODE LOGFILE`:**
  - write the failure file (step 1)
  - if `UPDATE_NO_HANDOVER=1`: die 1 pointing at the failure file
  - ask on the terminal: `Start an <agent> coding session to fix this, or abort the run? Type 'y' to start the session, anything else to abort:` (read one line; only `y`/`yes` proceeds — compare lowercase via `printf '%s' "$reply" | tr '[:upper:]' '[:lower:]'`, not `${x,,}`)
  - `y`: launch agent (step 3), then return so `run_step` re-runs the step, looping until it passes; give up after `UPDATE_MAX_HANDOVERS` (default 5) handovers with a die pointing at the failure file
  - anything else: die pointing at the failure file
- [ ] **Step 3: Implement `launch_agent`** — `opencode --prompt "$PROMPT"` or `claude "$PROMPT"` (agent from `UPDATE_AGENT`), run in `$ROOT`, stdin/stdout attached to the terminal, agent exit status ignored (the caller re-runs the step).
- [ ] **Step 4: Pin the handover prompt** (first message to the agent), step-specific:

```
The update step '<step>' failed with exit code <code>. Read <failfile> for the details
(step, exit code, last 80 lines of the log, git status). The repo is <root>.
Find and fix the cause so that step would pass.
[update-deps only:] If a dependency must be held back, pin it back now (edit app/package.json
with npm pkg set + npm install, or edit .mise.toml) so the working tree matches the fix.
[deploy and commit only:] This step ships code that already passed `just check`: fix only the
environment (authentication, network, quota). Do not change any file in the repo — a code fix
would ship unverified code: exit and tell the user to discard the changes and re-run
`just update`.
Do not deploy, do not push, do not commit. Do not add a Co-Authored-By trailer.
Exit the session when the step would pass; the script then re-runs the step.
```

- [ ] **Step 5: Verify with a stubbed failing step (hermetic, no real updates, no mutation left behind):**
  - temporarily change the `update-deps` recipe's first line to `@false` (so the step fails instantly)
  - run `UPDATE_NO_HANDOVER=1 scripts/update.sh` → expected: fails at `update-deps`, failure file `.update-state/failure-update-deps.md` written with the pinned contents, exit 1
  - run `scripts/update.sh` in a terminal (no env var) → expected: same failure, then the confirm prompt; answer anything except `y` → expected: run aborts, failure file still there
  - restore the recipe; `rm -rf .update-state`; confirm `git status` shows no leftover changes
  - (The `y` path launches a live agent session — verified only by the next real failure; not exercised here.)
- [ ] **Step 6: Commit**

```bash
git add scripts/update.sh
git commit -m "Add agent handover for failed update steps"
```

---

### Task 4: documentation

**Files:**
- Create: `doc/update-process.md`
- Modify: `AGENTS.md` (line 13 deploy instructions), `README.md` (Deployment section)

**Interfaces:** none (docs only).

- [ ] **Step 1: Write `doc/update-process.md`** covering, in this order:
  1. Quick start: run `just update` from the repo root in a terminal; what it does (update-deps → check → confirm → deploy → commit + push).
  2. The four recipes and what each runs (mirror the justfile comments).
  3. Pre-flight rules (branch, clean tracked tree, `git pull --ff-only`, `app/.env`, terminal + agent binary unless `UPDATE_NO_HANDOVER=1`).
  4. Failure handling: failure files in `.update-state/`, agent handover (what the agent may fix per step — pinning for update-deps, environment-only for deploy/commit), redo = discard + re-run; there is deliberately no state machine or holds file.
  5. Env var table: `UPDATE_AGENT` (`opencode` default / `claude`), `UPDATE_MAX_HANDOVERS` (5), `UPDATE_NO_HANDOVER=1`.
  6. Agent-driven runs: agents must set `UPDATE_NO_HANDOVER=1`, never kill a run mid-deploy, and must never approve the deploy prompt on the user's behalf.
  7. Non-goals (no OpenAPI regeneration, no infra preview, no holds.json).
- [ ] **Step 2: Fix `AGENTS.md`:** replace the stale line 13 (`npm run deploy:hosting` …) with: deploy via `just deploy` from the repo root; the full update process is `just update`, documented in `doc/update-process.md`.
- [ ] **Step 3: Add one line to `README.md`'s Deployment section:** updating tools/dependencies and redeploying is `just update` from the repo root; details in `doc/update-process.md`.
- [ ] **Step 4: Verify consistency:** `grep -n "UPDATE_AGENT\|UPDATE_MAX_HANDOVERS\|UPDATE_NO_HANDOVER" doc/update-process.md scripts/update.sh` — every name in the doc exists in the script with the same default; `just --list` output matches the doc's recipe list.
- [ ] **Step 5: Commit**

```bash
git add doc/update-process.md AGENTS.md README.md
git commit -m "Document the update process"
```

---

### Task 5: end-to-end verification (user-driven, touches production)

**Files:** none created; this task runs the real process with the user watching.

- [ ] **Step 1:** The **user** runs `just update` in their own terminal (an agent-run has no terminal and would refuse at pre-flight). Watch pre-flight, `update-deps`, `check`.
- [ ] **Step 2:** At the deploy confirmation, answer **no**. Verify: guidance message printed, exit 0, `git diff` shows only the expected version bumps in the four files.
- [ ] **Step 3:** Discard: `git checkout -- .mise.toml app/package.json app/package-lock.json app/Dockerfile`.
- [ ] **Step 4:** Re-run `just update`; this time answer **yes** at the confirmation. Verify: deploy runs, then commit + push.
- [ ] **Step 5:** Verify the result: `git log -1` shows "Update tools and dependencies"; `git show --stat HEAD` lists **only** the four files; the new Cloud Run revision is live (`gcloud run services describe shamvelo --region australia-southeast1`) and the app still serves (`gcloud logging read "resource.type=cloud_run_revision AND resource.labels.service_name=shamvelo" --limit 20`).
- [ ] **Step 6:** No commit — this task produces the process's own commit ("Update tools and dependencies") via the script itself.