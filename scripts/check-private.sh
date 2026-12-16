#!/bin/bash
# Fails if a file headed for the repo holds personal details: an email address, a home
# folder path, a private or SSH public key, or anything in the local pattern file.
#
# Personal strings (your name, email, hostnames) go in .lsim/private-patterns, one
# extended regex per line. That folder is gitignored, so the patterns never get committed.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

LOCAL_PATTERNS=".lsim/private-patterns"
GENERIC='[A-Za-z0-9._%+-]+@[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}|/(Users|home)/[a-z][a-z0-9._-]+/|BEGIN [A-Z ]*PRIVATE KEY|(ssh-ed25519|ssh-rsa|ecdsa-sha2-[a-z0-9]+) AAAA'
# Placeholder and service addresses that are fine to publish.
ALLOWED='@users\.noreply\.github\.com|@example\.(com|org)|noreply@anthropic\.com|/Users/<|/home/<'

FILES=()
while IFS= read -r -d '' f; do FILES+=("$f"); done < <(git ls-files -z -co --exclude-standard)
[ ${#FILES[@]} -eq 0 ] && exit 0

hits=$(grep -n -I -E "$GENERIC" -- "${FILES[@]}" 2>/dev/null | grep -v -E "$ALLOWED" || true)
if [ -f "$LOCAL_PATTERNS" ]; then
  local_hits=$(grep -n -I -i -E -f <(grep -v -E '^\s*(#|$)' "$LOCAL_PATTERNS") -- "${FILES[@]}" 2>/dev/null || true)
  hits=$(printf '%s\n%s' "$hits" "$local_hits" | sed '/^$/d')
fi

if [ -n "$hits" ]; then
  echo "check-private: personal details found (file:line):" >&2
  # Print locations only, so the check itself never echoes the secret into a log.
  echo "$hits" | cut -d: -f1,2 | sort -u >&2
  exit 1
fi
echo "check-private: clean (${#FILES[@]} files)"
