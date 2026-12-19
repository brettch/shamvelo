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

# update_files: the four updated files, plus holds.json when it exists — for
# discard instructions that stay valid as the tree changes.
update_files() {
  if [ -f holds.json ]; then printf '%s holds.json' "$FILES"; else printf '%s' "$FILES"; fi
}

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

  case "${UPDATE_MAX_HANDOVERS:-5}" in
    ''|*[!0-9]*) die "UPDATE_MAX_HANDOVERS must be a number, got '${UPDATE_MAX_HANDOVERS}'" ;;
  esac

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
    printf 'Step: %s\nExit code: %s\nTime: %s\nFull log: %s\n\n' \
      "$step" "$code" "$(date '+%Y-%m-%d %H:%M:%S %z')" "$logfile"
    printf '## Last 80 lines of the log\n\n```\n'
  } > "$failfile"
  tail -n 80 "$logfile" >> "$failfile" 2>/dev/null || true
  printf '```\n' >> "$failfile"
  {
    printf '\n## Working tree\n\n```\n'
    git status --short >> "$failfile" 2>/dev/null || true
    printf '```\n'
    printf '\n## Redo from scratch\n\nDiscard the changes and re-run the update:\n\n```\ngit checkout -- %s\n```\nThen re-run `just update`.\n' "$(update_files)"
  } >> "$failfile"
  printf '%s\n' "$failfile"
}

# handover_prompt STEP CODE FAILFILE: the agent's first message for a failed
# step. update-deps and install failures may be fixed by pinning a dependency
# back; deploy and commit failures may only fix the environment (the code
# already passed `just check`, and a code fix there would ship unverified).
handover_prompt() {
  local step="$1" code="$2" failfile="$3"
  cat <<EOF
The update step '$step' failed with exit code $code. Read $failfile for the details (step, exit code, last 80 lines of the log, git status). The repo is $ROOT.
Find and fix the cause so that step would pass.
EOF
  case "$step" in
    update-deps|install)
      cat <<'EOF'
If a dependency must be held back, pin it back now (edit app/package.json with npm pkg set + npm install, or edit .mise.toml) so the working tree matches the fix, and add a holds.json entry ({item, reason, recorded, apply}) so future runs re-apply it automatically.
EOF
      ;;
    deploy|commit)
      cat <<'EOF'
This step ships code that already passed `just check`: fix only the environment (authentication, network, quota). Do not change any file in the repo — a code fix would ship unverified code: exit and tell the user to discard the changes and re-run `just update`.
EOF
      ;;
  esac
  cat <<'EOF'
Do not deploy, do not push, do not commit. Do not add a Co-Authored-By trailer.
Exit the session when the step would pass; the script then re-runs the step.
EOF
}

# launch_agent STEP CODE FAILFILE: start an interactive agent session (UPDATE_AGENT,
# default opencode) with the handover prompt as its first message. The agent's
# exit status is ignored: the caller re-runs the failed step.
launch_agent() {
  local step="$1" code="$2" failfile="$3"
  local agent="${UPDATE_AGENT:-opencode}"
  local prompt
  prompt="$(handover_prompt "$step" "$code" "$failfile")"
  log "launching $agent for step $step; exit the session when the fix is done"
  if [ "$agent" = claude ]; then
    claude "$prompt" || true
  else
    opencode --prompt "$prompt" || true
  fi
  log "$agent session ended"
}

# handle_failure STEP CODE LOGFILE: write the failure file; without
# UPDATE_NO_HANDOVER, ask whether to start an agent session to fix the cause —
# a 'y' launches the session and returns 0 so run_step re-runs the step,
# anything else stops the run. With UPDATE_NO_HANDOVER=1 it always stops.
handle_failure() {
  local step="$1" code="$2" logfile="$3"
  local failfile agent reply=""
  failfile="$(write_failure_file "$step" "$code" "$logfile")"
  if [ "${UPDATE_NO_HANDOVER:-}" != "1" ]; then
    agent="${UPDATE_AGENT:-opencode}"
    log "step $step failed; the cause is described in $failfile"
    printf '%s ' "Start an $agent coding session to fix this, or abort the run? Type 'y' to start the session, anything else to abort: " >&2
    IFS= read -r reply || reply=""
    case "$(printf '%s' "$reply" | tr '[:upper:]' '[:lower:]')" in
      y|yes)
        launch_agent "$step" "$code" "$failfile"
        return 0
        ;;
    esac
  fi
  die "step $step failed with exit $code (see $failfile)"
}

# run_step NAME CMD...: run CMD in a subshell with stdin from /dev/null, output
# streamed to the console and tee'd to .update-state/step-NAME.log. The exit
# code is captured via a file (never PIPESTATUS). On failure, handle_failure is
# called; if it returns (after an agent session fixed the cause), the step
# re-runs, up to UPDATE_MAX_HANDOVERS (default 5) handovers per step.
run_step() {
  local name="$1"
  shift
  local logfile="$STATE_DIR/step-$name.log"
  local rcfile="$STATE_DIR/step-$name.rc"
  local rc=""
  local handovers=0
  local failfile=""
  mkdir -p "$STATE_DIR"
  while :; do
    rm -f "$rcfile"
    {
      rc=0
      ( "$@" ) </dev/null 2>&1 || rc=$?
      printf '%s' "$rc" > "$rcfile"
    } 2>&1 | tee "$logfile" >&2 || true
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
    if [ "$handovers" -ge "${UPDATE_MAX_HANDOVERS:-5}" ]; then
      failfile="$(write_failure_file "$name" "$rc" "$logfile")"
      die "step $name still failing after $handovers handover(s) (see $failfile)"
    fi
    handle_failure "$name" "$rc" "$logfile"
    handovers=$((handovers + 1))
  done
}

# holds_validate: exit 0 when holds.json is absent or a valid JSON array of
# {item, reason, apply} string entries; exit 1 with a message otherwise.
holds_validate() {
  [ -f holds.json ] || return 0
  jq -e 'type == "array" and all(.[]; type == "object" and (.item | type == "string") and (.reason | type == "string") and (.apply | type == "string"))' holds.json >/dev/null 2>&1 \
    || { echo "ERROR: holds.json is invalid — expected a JSON array of {item, reason, apply} entries" >&2; return 1; }
}

# holds_count: number of entries in holds.json (0 when absent or []).
holds_count() {
  [ -f holds.json ] || { echo 0; return 0; }
  jq 'length' holds.json
}

# holds_items: comma-separated item names in holds.json (for log messages).
holds_items() {
  jq -r '[.[].item] | join(", ")' holds.json 2>/dev/null || echo "?"
}

# apply_holds: run every hold's apply command from the repo root.
apply_holds() {
  local cmd
  while IFS= read -r cmd; do
    [ -n "$cmd" ] || continue
    log "applying hold: $cmd"
    ( eval "$cmd" ) </dev/null || return 1
  done < <(jq -r '.[].apply' holds.json)
}

# install_step: run `just install` with the version-holds protocol
# (all-or-nothing): the latest versions are tried first; if the install passes,
# every hold is lifted. If it fails and holds exist, every hold's apply command
# is re-run and the install is retried once; a second failure fails the step.
install_step() {
  holds_validate || return 1
  if mise exec -- just install; then
    if [ "$(holds_count)" -gt 0 ]; then
      log "holds lifted — the latest versions installed cleanly: $(holds_items)"
      printf '[]\n' > holds.json
    fi
    return 0
  fi
  if [ "$(holds_count)" -gt 0 ]; then
    log "install failed with the latest versions ($(holds_items)); re-applying holds"
    apply_holds || return 1
    log "retrying the install with holds applied"
    if mise exec -- just install; then
      log "holds still applied: $(holds_items)"
      return 0
    fi
  fi
  return 1
}

# commit_changes: stage the updated files (plus holds.json when present) and
# nothing else, commit if anything changed, then push unconditionally — git
# push is idempotent, and a re-run after a failed push must actually re-push.
commit_changes() {
  git add .mise.toml app/package.json app/package-lock.json app/Dockerfile
  if [ -f holds.json ]; then
    git add holds.json
  fi
  if git diff --cached --quiet; then
    log "No version changes to commit."
  else
    git commit -m "Update tools and dependencies"
  fi
  git push
}

main() {
  preflight
  run_step update-deps mise exec -- just update-deps
  run_step install install_step
  run_step check mise exec -- just check
  log "Checks passed (lint, build and tests)."
  printf '%s ' "Deploy to production now? [y/N]: "
  local reply="" files
  IFS= read -r reply || reply=""
  files="$(update_files)"
  case "$(printf '%s' "$reply" | tr '[:upper:]' '[:lower:]')" in
    y|yes) ;;
    *)
      log "Updates applied locally but not deployed."
      log "Either run \`just deploy\` then commit and push the changed files ($files),"
      log "or discard with \`git checkout -- $files\` and re-run \`just update\`."
      exit 0
      ;;
  esac
  run_step deploy mise exec -- just deploy
  run_step commit commit_changes
  log "Update complete: deployed, committed and pushed."
}

main "$@"
