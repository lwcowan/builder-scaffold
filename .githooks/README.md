# The private key check

Stops private keys and recovery phrases from being committed or pushed. It needs only Git, and works the same on Windows, macOS and Linux.

## Turn it on

Git doesn't turn on a repository's hooks by itself. Run this once in each clone, from the repository's folder:

```bash
git config core.hooksPath .githooks
```

`git config core.hooksPath` then prints `.githooks`.

## What it does

- **On commit**, it reads every staged file.
- **On push**, it reads every file version and commit message that the remote doesn't have yet, so a key that was added and then removed is still found.
- **On GitHub**, the "Private keys" workflow does the same for each pull request, and for pushes to `main` and `cycle-8`. By then the key is already public: this check tells you, it doesn't protect you.

It looks for:

- Sui private keys (`suiprivkey1...`), and Sui keystore entries
- recovery phrases: 12 or more words in a row from the English BIP-39 list
- PEM private keys
- long values given to names such as `ADMIN_PRIVATE_KEY` or `secretKey`
- files that normally hold keys: `.env`, `.env.*`, `*.keystore`, `*.pem` and `*.key`, except `.env` examples that end in `example` or `sample`

It prints the file, the line and the kind of key, never the key.

## What it can't catch

- Keys inside images, archives or encrypted files, or split up or encoded another way.
- A raw hex key with no telling name next to it. It looks the same as a Sui address.
- Recovery phrases in other languages, or with other text between the words.
- Passwords and API tokens.
- Anything outside Git: chat, screenshots, cloud backups, copied folders.
- Commits made with `--no-verify`, in a clone where it isn't turned on, on a branch that doesn't have this folder, or on GitHub's website.

So keep real keys out of this folder altogether.

## If it stops you

Take the key out of the file, stage the file again, and commit. If the push was stopped, the key is in an earlier commit: rewrite that commit before you push. If the key was ever pushed or shared, treat it as exposed and move what it controls to a new wallet. Deleting it from GitHub is not enough.

If what it found isn't a key, change the pattern in [`check-keys.sh`](check-keys.sh) rather than skipping the check.

`bip39-english.txt` is the [standard English word list](https://github.com/bitcoin/bips/blob/master/bip-0039/english.txt), unchanged.
