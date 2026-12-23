#!/bin/sh
# Looks for private keys and recovery phrases in what Git is about to record or
# publish. It names the file and line, and never prints the key itself.
#
#   check-keys.sh staged             the files staged for commit
#   check-keys.sh range <rev-list>   every file version and commit message in
#                                    those commits, e.g. range HEAD --not main
#
# Uses only sh, awk and Git, which Git for Windows includes, so it runs the same
# on Windows, macOS and Linux. Exits 1 if it finds a key, or if it can't check.
set -eu
export LC_ALL=C

words="$(dirname "$0")/bip39-english.txt"

# One "<object id> <path>" line for each thing to read. Submodules are skipped:
# their files are in another repository.
case "${1:-}" in
  staged)
    list=$(git -c core.quotePath=false diff-index --cached --diff-filter=d HEAD --)
    list=$(printf '%s\n' "$list" | awk -F '\t' '
      split($1, meta, " ") && meta[2] != "160000" { print meta[4] " " $2 }')
    ;;
  range)
    shift
    commits=$(git rev-list "$@")
    files=$(git -c core.quotePath=false rev-list --objects \
      --filter=object:type=blob --filter-provided-objects "$@")
    list=$(printf '%s\n' "$commits" | awk 'NF { print $1 " (commit message)" }'
      printf '%s\n' "$files")
    ;;
  *)
    echo "usage: check-keys.sh staged | range <rev-list arguments>" >&2
    exit 2
    ;;
esac

list=$(printf '%s\n' "$list" | awk 'NF')
[ -n "$list" ] || exit 0
count=$(printf '%s\n' "$list" | awk 'END { print NR }')

# Marks where each file starts in the stream below.
mark="@@check-keys-$$-$(date +%s)@@"

# Removing NUL bytes makes UTF-16 text readable, which is what ">" writes in
# Windows PowerShell 5.
printf '%s\n' "$list" |
  git cat-file --batch="$mark %(rest)" |
  tr -d '\000\r' |
  awk -v mark="$mark" -v count="$count" -v words="$words" '
    function found(what) {
      if ((path, what) in seen) return
      seen[path, what] = 1
      bad = 1
      print "  " path (line ? ":" line : "") "  " what
    }

    # Files that hold keys, whatever is in them. .gitignore covers these too,
    # but "git add -f" gets past it.
    function check_name(name) {
      sub(/.*\//, "", name)
      sub(/"$/, "", name)
      name = tolower(name)
      if (name ~ /^\.env.*(example|sample)$/) return
      if (name ~ /^\.env(\..*)?$/ || name ~ /\.(keystore|pem|key)$/)
        found("a file that normally holds keys")
    }

    # Whether "start" is followed by a run of "min" to "max" characters in "set".
    function has(text, start, set, min, max,    n) {
      while (match(text, start)) {
        text = substr(text, RSTART + RLENGTH)
        n = match(text, "^" set "+") ? RLENGTH : 0
        if (n >= min && n <= max) return 1
      }
      return 0
    }

    # 12 words in a row from the BIP-39 list, on one line or several. Words in
    # alphabetical order are a word list, not a phrase.
    function check_phrase(text,    n, i, w, part) {
      n = split(text, part, /[^a-z]+/)
      for (i = 1; i <= n; i++) {
        w = part[i]
        if (w == "") continue
        if (!(w in bip39)) { run = 0; sorted = 0; last = ""; continue }
        run++
        sorted = (w > last) ? sorted + 1 : 1
        last = w
        if (run >= 12 && sorted < 12) found("a recovery phrase")
      }
    }

    BEGIN {
      while ((getline w < words) > 0) { sub(/\r$/, "", w); bip39[w] = 1; loaded++ }
      if (loaded != 2048) { print "  can\047t read " words; exit }
    }

    index($0, mark " ") == 1 {
      path = substr($0, length(mark) + 2)
      line = 0; run = 0; sorted = 0; last = ""
      files++
      check_name(path)
      next
    }

    {
      line++
      lower = tolower($0)

      # suiprivkey1 and 59 more characters, as the Sui CLI and wallets export.
      if (has(lower, "suiprivkey1", "[a-z0-9]", 50, 999))
        found("a Sui private key")

      if (lower ~ /-----begin [a-z ]*private key/)
        found("a PEM private key")

      # sui.keystore or a "sui keytool generate" file under another name: 33
      # bytes in base64, in a JSON list or alone on a line.
      if (has($0, "(^|[[,])[ \t]*\"?[AB]", "[A-Za-z0-9+/]", 43, 43))
        found("a Sui keystore entry")

      # A raw key given to a name such as ADMIN_PRIVATE_KEY or secretKey.
      if (has(lower, "(private|secret)[_-]?key[a-z0-9_]*[\"\047]?[ \t]*[:=][ \t]*[\"\047]?", "[a-z0-9+/]", 43, 999))
        found("a private key value")

      check_phrase(lower)
    }

    END {
      if (loaded == 2048 && files != count) {
        print "  read " files + 0 " of " count " files"
        loaded = 0
      }
      exit (bad || loaded != 2048)
    }' >&2 || {
  cat >&2 <<'MSG'

Stopped: the files above may hold a private key, or could not be checked.
Take the key out, and keep it outside this repository. If it was ever pushed or
shared, treat it as exposed: move what it controls to a new wallet.
See .githooks/README.md.
MSG
  exit 1
}
