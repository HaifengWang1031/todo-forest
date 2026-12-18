#!/bin/bash
# Everything that has to pass before a change ships: syntax, lint, the test
# suite, the coverage thresholds, and the host's own mod check when herdr-app is
# installed.
set -u
cd "$(dirname "$0")/.." || exit 1

status=0
step() {
  echo
  echo "== $1"
  shift
  "$@" || status=1
}

step "syntax" bash -c 'for f in *.js tests/*.mjs tests/mocks/*.mjs scripts/*.mjs; do node --check "$f" || exit 1; done'
step "lint" node scripts/lint.mjs
step "tests" node --test tests/
step "coverage" npm run coverage

herdr=""
if command -v herdr-app >/dev/null 2>&1; then
  herdr="herdr-app"
elif [ -x "$HOME/.local/bin/herdr-app" ]; then
  herdr="$HOME/.local/bin/herdr-app"
fi

echo
if [ -n "$herdr" ]; then
  echo "== herdr-app check"
  "$herdr" check "$PWD" || status=1
else
  echo "== herdr-app check (skipped: herdr-app is not installed)"
fi

echo
if [ "$status" -eq 0 ]; then
  echo "ci: every step passed"
else
  echo "ci: something failed"
fi
exit "$status"
