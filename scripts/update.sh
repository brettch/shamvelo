#!/usr/bin/env bash
# Update orchestrator: upgrades tools and dependencies, checks, deploys after a
# confirmation, then commits and pushes. A failed step writes a failure file and
# (with a terminal) offers an agent session to fix it, then re-runs the step.
# See doc/update-process.md for the full reference.
set -euo pipefail

# Repo root from this script's location, so it works from any cwd.
script_source="${BASH_SOURCE[0]}"
if command -v realpath >/dev/null 2>&1; then
  script_source="$(realpath "$script_source")"
fi
ROOT="$(cd "$(dirname "$script_source")/.." && pwd)"
cd "$ROOT"

STATE_DIR="$ROOT/.update-state"
FILES=".mise.toml app/package.json app/package-lock.json app/Dockerfile"

log() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# Preflight runs before anything mutates. Local checks first (fail fast, no
# network); the fast-forward pull comes last.
preflight() {
  local tool expected current agent
  for tool in git just mise jq; do
    command -v "$tool" >/dev/null 2>&1 || die "missing required tool: $tool"
  done

  expected="$(git symbolic-ref --short -q refs/remotes/origin/HEAD 2>/dev/null || true)"
  if [ -z "$expected" ]; then
    expected="main"
  else
    expected="${expected#*/}"
  fi
  current="$(git rev-parse --abbrev-ref HEAD)"
  [ "$current" = "$expected" ] || die "must be on the default branch ($expected), currently on $current"

  if ! git diff --quiet || ! git diff --cached --quiet; then
    die "tracked files have uncommitted changes ($(git diff --name-only HEAD | tr '\n' ' ')); commit or stash them first"
  fi

  [ -f app/.env ] || die "app/.env is missing"

  if [ "${UPDATE_NO_HANDOVER:-}" != "1" ]; then
    agent="${UPDATE_AGENT:-opencode}"
    case "$agent" in
      opencode|claude) ;;
      *) die "unknown UPDATE_AGENT '$agent' (use opencode or claude)" ;;
    esac
    command -v "$agent" >/dev/null 2>&1 || die "agent '$agent' (UPDATE_AGENT) not found on PATH"
    { [ -t 0 ] && [ -t 1 ]; } || die "no terminal: an interactive $agent handover needs stdin and stdout to be a terminal; set UPDATE_NO_HANDOVER=1 for agent-driven runs"
  fi

  git pull --ff-only || die "git pull --ff-only failed (diverged or offline); resolve the problem and re-run"
}

# write_failure_file STEP CODE LOGFILE: write .update-state/failure-STEP.md and
# print its path.
write_failure_file() {
  local step="$1" code="$2" logfile="$3"
  local failfile="$STATE_DIR/failure-$step.md"
  mkdir -p "$STATE_DIR"
  {
    printf '# Failed step: %s\n\n' "$step"
    printf 'Step: %s\nExit code: %s\nFull log: %s\n\n' "$step" "$code" "$logfile"
    printf '## Last 80 lines of the log\n\n```\n'
  } > "$failfile"
  tail -n 80 "$logfile" >> "$failfile" 2>/dev/null || true
  printf '```\n' >> "$failfile"
  printf '%s\n' "$failfile"
}

# handle_failure STEP CODE LOGFILE: record the failure and stop the run.
# Task 3 extends this to offer an agent session and return, so that run_step
# re-runs the failed step.
handle_failure() {
  local failfile
  failfile="$(write_failure_file "$1" "$2" "$3")"
  die "step $1 failed with exit $2 (see $failfile)"
}

# run_step NAME CMD...: run CMD in a subshell with stdin from /dev/null, output
# streamed to the console and tee'd to .update-state/step-NAME.log. The exit
# code is captured via a file (never PIPESTATUS). On failure, handle_failure
# is called; if it returns (Task 3, after an agent session), the step re-runs.
run_step() {
  local name="$1"
  shift
  local logfile="$STATE_DIR/step-$name.log"
  local rcfile="$STATE_DIR/step-$name.rc"
  local rc=""
  mkdir -p "$STATE_DIR"
  while :; do
    rm -f "$rcfile"
    {
      rc=0
      ( "$@" ) </dev/null 2>&1 || rc=$?
      printf '%s' "$rc" > "$rcfile"
    } 2>&1 | tee "$logfile" >&2
    if [ -f "$rcfile" ]; then
      IFS= read -r rc < "$rcfile" || true
    fi
    rm -f "$rcfile"
    case "$rc" in
      ''|*[!0-9]*) rc=1 ;;
    esac
    if [ "$rc" -eq 0 ]; then
      return 0
    fi
    handle_failure "$name" "$rc" "$logfile"
  done
}

# commit_changes: stage the four files the update touches and nothing else,
# commit and push if anything changed.
commit_changes() {
  git add .mise.toml app/package.json app/package-lock.json app/Dockerfile
  if git diff --cached --quiet; then
    log "No version changes to commit."
    return 0
  fi
  git commit -m "Update tools and dependencies"
  git push
}

main() {
  preflight
  run_step update-deps mise exec -- just update-deps
  run_step check mise exec -- just check
  log "Checks passed (lint, build and tests)."
  printf '%s ' "Deploy to production now? [y/N]: "
  local reply=""
  IFS= read -r reply || reply=""
  case "$(printf '%s' "$reply" | tr '[:upper:]' '[:lower:]')" in
    y|yes) ;;
    *)
      log "Updates applied locally but not deployed."
      log "Either run \`just deploy\` then commit and push the four files ($FILES),"
      log "or discard with \`git checkout -- $FILES\` and re-run \`just update\`."
      exit 0
      ;;
  esac
  run_step deploy mise exec -- just deploy
  run_step commit commit_changes
  log "Update complete: deployed, committed and pushed."
}

main "$@"