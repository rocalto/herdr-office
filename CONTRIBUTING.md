# Contributing

Thanks for helping with the office. Bug reports, ideas and pull requests are all welcome.

## Before you start

- **A bug:** open an issue with the Herdr version, your OS, what you did and what you saw. A screenshot helps.
- **A change bigger than a fix:** open an issue first, so we can agree on it before you spend time on it.
- **A security problem:** don't open an issue; see [SECURITY.md](SECURITY.md).

## Making a change

1. Fork the repository and branch from `master`.
2. Make the change. [DESIGN.md](DESIGN.md) describes the visual system and [GLOSSARY.md](GLOSSARY.md) the words the code uses.
3. Run the tests (Node 22 or later, nothing to install):

   ```sh
   node --test
   ```

4. If you changed a Classic drawing, rebuild the sprites and commit the result:

   ```sh
   node mods/office/art/build.mjs
   ```

5. If you have Herdr, check the mod: `herdr-app check mods/office`.
6. Open a pull request that says what changed and why. Add a screenshot or a short recording for anything you can see.

CI runs the tests on Node 22 and 24 and checks the sprites are up to date. Pull requests are squash-merged into `master`.

More on the tests, the art and the demo recording is in the README's [For contributors](README.md#for-contributors) section.

## Licence

By contributing you agree that your work is released under the [MIT licence](LICENSE), like the rest of the office.

## Conduct

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
