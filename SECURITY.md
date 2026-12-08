# Security

## Reporting a vulnerability

Please don't open a public issue for a security problem. Report it privately through GitHub instead: **Security → Report a vulnerability** on this repository ([direct link](https://github.com/rocalto/herdr-office/security/advisories/new)).

Say what you found, how to reproduce it and what it lets someone do. You should hear back within a week. Once a fix is out, the advisory is published with credit to you, unless you'd rather not be named.

## What's in scope

The office mod in `mods/office/`, its layout and its keys. It runs inside Herdr, reads your GitHub data with the `gh` you are signed in with, and reads the files under `~/.config/herdr-app`. Problems in Herdr itself belong to Herdr.

Only the latest commit on `master` is supported.
