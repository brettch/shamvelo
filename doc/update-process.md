# Update process

One command upgrades the tools and dependencies, verifies them, redeploys to Cloud Run, and commits and pushes the result.

## Quick start

Run this from the repo root, in a terminal:

```bash
just update
```

It runs, in order: update dependency versions → install → lint/build/test → ask whether to deploy → deploy → commit and push. If any step fails, the run stops and (in a terminal) offers to start an agent session to fix it — see [Failure handling](#failure-handling).

## Recipes

The root justfile also exposes the pieces as standalone recipes:

| Recipe | What it runs |
|--------|--------------|
| `just update` | the full process (`scripts/update.sh`) |
| `just update-deps` | `mise upgrade --bump`, then `npm-check-updates -u` in `app/` (bumps the versions in package.json) |
| `just install` | `npm install` in `app/`, then bumps the `node:` pin in `app/Dockerfile` to mise's node version; the update process retries this step after re-applying holds |
| `just check` | `npm run lint && npm test` in `app/` (the test script builds first) |
| `just deploy` | sources `app/.env`, then `gcloud run deploy shamvelo --source .` with the flags documented in the README |

## Pre-flight

Before anything is changed, `scripts/update.sh` refuses to run unless:

- `git`, `just`, `mise` and `jq` are on PATH.
- You are on the default branch (`main`).
- No tracked file has uncommitted changes (untracked files are fine). Commit or stash first — the update's commit stages only the files it touches (plus `holds.json` when present).
- `app/.env` exists.
- `UPDATE_MAX_HANDOVERS`, if set, is a number.
- Unless `UPDATE_NO_HANDOVER=1`: the agent binary (`UPDATE_AGENT`, default `opencode`) is on PATH, and stdin and stdout are terminals (an interactive handover needs them).

It then fast-forward pulls (`git pull --ff-only`) — the last pre-flight check, after all the local ones.

## The deploy confirmation

After `check` passes, the script asks **"Deploy to production now? [y/N]"**. Only `y`/`yes` deploys. Anything else leaves the updates applied locally and uncommitted, and prints the two ways forward: run `just deploy` and commit the changed files yourself, or discard them with the `git checkout` command the run prints (covering `.mise.toml`, `app/package.json`, `app/package-lock.json`, `app/Dockerfile`, and `holds.json`) and re-run `just update`.

## Version holds

`holds.json` (repo root) pins dependencies back when the latest version breaks the install. It is a JSON array of `{item, reason, recorded, apply}` entries; `apply` is a shell command run from the repo root that re-pins the item.

The update process tries the latest versions first: if `just install` passes with holds present, every hold is lifted automatically (`holds.json` becomes `[]`) and the lift is committed with the update. If the install fails, every hold's `apply` command is re-run and the install is retried once; a second failure fails the step like any other (see [Failure handling](#failure-handling)). Holds that stay are named in the run log.

The install runs `npm install --strict-peer-deps`: a peer dependency conflict fails the install instead of being silently overridden, so a successful install really means the versions work together — that is what makes the hold gate reliable. (Without it npm has been seen to install a conflicting combination with only a warning, which the linter then rejects at run time.)

A hold therefore cannot outlive the breakage that motivated it — every run retries the latest versions first. The current hold pins `typescript` to 6.0.3 because the latest typescript-eslint (stable and canary) does not yet support TypeScript 7.

## Failure handling

- Each step's output is streamed to the console and saved to `.update-state/step-<step>.log`.
- On failure the run stops and writes `.update-state/failure-<step>.md`: the step, exit code, time, log path, the last 80 log lines, the working-tree status, and the exact commands to discard the changes and redo.
- In a terminal it asks whether to start an agent session to fix the cause. Answering `y` starts the agent (`UPDATE_AGENT`) with the failure file as its first message; when the session ends, the step re-runs — up to `UPDATE_MAX_HANDOVERS` times per step.
- What the agent may fix depends on the step: for `update-deps` and `install` it may pin a dependency back (edit `app/package.json` or `.mise.toml`, and consider a `holds.json` entry); for `deploy` and `commit` only the environment (authentication, network, quota) — the code already passed `check`, and a code fix there would ship unverified.
- If you walk away from a failed run, discard and redo: the failure file contains the exact `git checkout` command. There is deliberately no run state to resume — the steps are cheap to redo.

## Environment variables

| Variable | Default | Meaning |
|----------|---------|---------|
| `UPDATE_AGENT` | `opencode` | agent started for a failed step (`opencode` or `claude`) |
| `UPDATE_MAX_HANDOVERS` | `5` | handovers allowed per step before the run gives up |
| `UPDATE_NO_HANDOVER` | unset | `1` = stop at the first failed step; no terminal or agent binary needed |

## Agent-driven runs

An agent driving the script (for example through a tool without a terminal) must:

- set `UPDATE_NO_HANDOVER=1` — pre-flight refuses without a terminal otherwise;
- never kill a run mid-deploy;
- never answer the deploy confirmation on the user's behalf: approving a production deploy is the user's decision.

## npm overrides

`app/package.json` pins four transitive dependencies with `overrides` to clear known vulnerabilities their parent packages have not picked up yet: `@fastify/busboy` and `websocket-driver` (via firebase-admin), `cross-spawn` (via eslint and jest), and `protobufjs` (via @google-cloud/firestore). An override replaces the version range the parent requests; npm never re-evaluates overrides on its own.

**Review rule:** whenever `just update` bumps a parent package — firebase-admin, eslint, jest, or @google-cloud/firestore — re-check its related override: remove the entry, run `npm install` in `app/`, then `npm audit` and `just check`. If the audit is clean without it, leave it removed; if vulnerabilities return, add it back (widening the range if needed).

The remaining moderate advisories are all in the jest toolchain — dev-only, never executed at runtime — and fixing them needs breaking changes inside jest's own dependencies, so they wait for upstream jest releases.

## Known limitations and non-goals

- A node major bump needs the `@tsconfig/nodeXX` devDependency and the `tsconfig.json` extends-path updated by hand; `just check` catches the TypeScript fallout (it never builds the Docker image).
- OpenAPI client regeneration (`strava:openapi` + `strava:generate`) is deliberately not part of `update` — generated code stays a deliberate act.
- No infra preview: there is no Pulumi here, so `just check` is the gate before the deploy.
