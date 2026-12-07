#!/bin/sh
# A made-up agent session for scripts/capture-loop.sh: the asking worker's terminal in the panel.
# Nothing here runs anything; it prints and waits.
b=$(printf '\033[1m') d=$(printf '\033[2m') r=$(printf '\033[0m') g=$(printf '\033[32m') y=$(printf '\033[33m') c=$(printf '\033[36m')
clear
cat <<TXT
${d}~/work/tidepool-desktop  (fix-login)${r}

${b}> The login form rejects emails with a plus sign. Fix it and add a test.${r}

${c}●${r} Reading src/auth/validate.ts
${c}●${r} Reading test/auth/validate.test.ts
${c}●${r} The email pattern stops at "+". Widening it to RFC 5322's local part.

  ${d}src/auth/validate.ts${r}
  ${d}12${r}  ${y}-${r} const EMAIL = /^[a-z0-9._-]+@[a-z0-9.-]+\$/i;
  ${d}12${r}  ${g}+${r} const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\$/i;

${c}●${r} Added 3 cases to test/auth/validate.test.ts

${b}${y}?${r} ${b}Run the test suite?${r}  ${d}npm test -- auth${r}
  ${b}1. Yes${r}
  2. Yes, and don't ask again for npm test
  3. No, tell the agent what to do differently

TXT
exec sleep 86400
