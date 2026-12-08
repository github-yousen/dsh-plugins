#!/bin/sh
# One-command install of the dsh-plugins packages into a DeepSeek Harness profile.
#
# Clones (or updates) https://github.com/github-yousen/dsh-plugins into
# $DSH_PLUGINS_DIR (default: ~/.dsh-plugins), then installs the selected
# packages with `dsh plugin --profile <profile> add <local path>`.
#
# A local-path install is a pnpm link: no GitHub access is needed after the
# clone, no commit pinning, and no build-script approval. Updating later is
# `git -C ~/.dsh-plugins pull` followed by a DSH restart.
#
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/github-yousen/dsh-plugins/main/install.sh | sh
#   ./install.sh --all --profile desktop
#   ./install.sh --packages session-bridge,learning-quiz --profile web
#   ./install.sh --list

set -eu

REPO_URL='https://github.com/github-yousen/dsh-plugins.git'
REF="${DSH_PLUGINS_REF:-main}"
DIR="${DSH_PLUGINS_DIR:-$HOME/.dsh-plugins}"
PROFILE=''
ALL=''
LIST=''
PACKAGES=''

# name|one-line description, kept in sync with README.md
CATALOG='workbuddy-browser|Drive your logged-in Chrome/Edge through the WorkBuddy extension (Windows only)
novel-mode|Novel Mode: deterministic novel-writing engine (needs pwsh + python)
session-bridge|Read-only bridge for local CodeBuddy/WorkBuddy/Codex/Claude Code conversations
cb-model-sync|Aggregate and deduplicate the Buddy products model catalogs into DSH
superagent-lite|Sidebar Superagent panel: one worker session per task, one router session
learning-quiz|Interactive multiple-choice quiz card rendered inside an answer
force-steer|Make an inserted prompt interrupt the running turn instead of waiting for the step
one-liner|Close every answer with a one-sentence summary bubble
nu-executor|Replace the command-line backend with Nushell (needs nu installed)'

step()  { printf '==> %s\n' "$1"; }
warn()  { printf '!!  %s\n' "$1" >&2; }
fail()  { printf 'xx  %s\n' "$1" >&2; exit 1; }

names() { printf '%s\n' "$CATALOG" | cut -d'|' -f1; }
known() { names | grep -Fxq "$1"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --all) ALL=1 ;;
    --list) LIST=1 ;;
    --profile) PROFILE="${2:-}"; shift ;;
    --profile=*) PROFILE="${1#--profile=}" ;;
    --packages) PACKAGES="${2:-}"; shift ;;
    --packages=*) PACKAGES="${1#--packages=}" ;;
    --dir) DIR="${2:-}"; shift ;;
    --dir=*) DIR="${1#--dir=}" ;;
    --ref) REF="${2:-}"; shift ;;
    --ref=*) REF="${1#--ref=}" ;;
    -h|--help)
      sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'
      exit 0 ;;
    *) fail "unknown argument: $1 (try --help)" ;;
  esac
  shift
done

if [ -n "$LIST" ]; then
  printf 'Available packages:\n'
  printf '%s\n' "$CATALOG" | while IFS='|' read -r name desc; do
    printf '  %-20s %s\n' "$name" "$desc"
  done
  exit 0
fi

if [ -z "$ALL" ] && [ -z "$PACKAGES" ]; then
  printf 'dsh-plugins installer\n\nAvailable packages:\n'
  i=1
  printf '%s\n' "$CATALOG" | while IFS='|' read -r name desc; do
    printf '  [%s] %-20s %s\n' "$i" "$name" "$desc"
    i=$((i + 1))
  done
  printf '  [a] all of them\n\n'
  printf 'Which ones? (e.g. 1,3 or a) '
  read -r answer || answer=''
  [ -n "$answer" ] || fail 'nothing selected'
  if [ "$answer" = 'a' ]; then
    ALL=1
  else
    PACKAGES=''
    old_ifs="$IFS"
    IFS=','
    for token in $answer; do
      IFS="$old_ifs"
      token=$(printf '%s' "$token" | tr -d ' \t')
      [ -n "$token" ] || continue
      case "$token" in
        ''|*[!0-9]*) PACKAGES="$PACKAGES,$token" ;;
        *) PACKAGES="$PACKAGES,$(names | sed -n "${token}p")" ;;
      esac
      IFS=','
    done
    IFS="$old_ifs"
    PACKAGES="${PACKAGES#,}"
  fi
fi

if [ -n "$ALL" ]; then
  SELECTED=$(names | tr '\n' ' ')
else
  SELECTED=$(printf '%s' "$PACKAGES" | tr ',' '\n' | tr -d ' \t' | sed '/^$/d' | sort -u | tr '\n' ' ')
fi
[ -n "$SELECTED" ] || fail 'nothing selected'

for name in $SELECTED; do
  known "$name" || fail "unknown package: $name (run with --list)"
done

command -v git >/dev/null 2>&1 || fail 'git is required but was not found on PATH'
command -v dsh >/dev/null 2>&1 || fail 'the dsh CLI was not found. Install DeepSeek Harness, or put dsh on PATH, then run this again.'

if [ -z "$PROFILE" ]; then
  profiles_root="${DSH_HOME:-$HOME/.dsh}/profiles"
  if [ -d "$profiles_root" ]; then
    for candidate in desktop web; do
      if [ -d "$profiles_root/$candidate" ]; then PROFILE="$candidate"; break; fi
    done
    if [ -z "$PROFILE" ]; then
      count=$(find "$profiles_root" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')
      if [ "$count" = '1' ]; then PROFILE=$(basename "$(find "$profiles_root" -mindepth 1 -maxdepth 1 -type d | head -n 1)"); fi
    fi
  fi
  [ -n "$PROFILE" ] || PROFILE='desktop'
  warn "no --profile given; using '$PROFILE'"
fi

if [ -d "$DIR/.git" ]; then
  step "updating $DIR"
  git -C "$DIR" fetch --depth 1 origin "$REF" || fail 'git fetch failed'
  git -C "$DIR" checkout -q FETCH_HEAD || fail 'git checkout failed'
elif [ -e "$DIR" ]; then
  fail "$DIR exists but is not a git checkout; remove it or pass --dir"
else
  step "cloning into $DIR"
  git clone --depth 1 --branch "$REF" "$REPO_URL" "$DIR" || fail 'git clone failed'
fi

FAILED=''
for name in $SELECTED; do
  path="$DIR/packages/$name"
  [ -f "$path/package.json" ] || fail "package directory missing: $path"
  step "installing $name into profile '$PROFILE'"
  if dsh plugin --profile "$PROFILE" add "$path"; then
    printf '    ok\n'
  else
    warn "    failed; see the diagnostics path dsh printed above"
    FAILED="$FAILED $name"
  fi
done

printf '\n'
if [ -n "$FAILED" ]; then
  warn "failed:$FAILED"
  warn 'A git-hosted install may need a build-script approval in the profile pnpm-workspace.yaml; a local path install never does.'
  exit 1
fi
printf 'Done. Restart DeepSeek Harness so the bundle layers are composed.\n'
printf 'Update later with:  git -C "%s" pull\n' "$DIR"
