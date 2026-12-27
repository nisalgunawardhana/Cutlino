# Contributing to Cutlino

Thank you for helping. Bug reports, ideas, translations and code are all welcome.

## Before you start

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems privately, as described in the [security policy](SECURITY.md).

Cutlino is **source-available**, not open source. You may fork it only to send changes back here. By sending a change you agree to [section 5 of the license](LICENSE): you confirm you have the right to send it, and you give the owner the right to use, change, distribute and sell it.

## Report a bug or suggest an idea

[Open an issue](https://github.com/nisalgunawardhana/cutlino/issues). For a bug, say:

- what you did, what you expected and what happened
- your system (macOS, Windows or web) and the Cutlino version
- a screenshot, and the error text if there is one. In the desktop app, errors are written to `server.log` (Mac: `~/Library/Application Support/Cutlino`, Windows: `%APPDATA%\Cutlino`)

Never paste API keys or private videos. For a large change, open an issue first so we can agree on it.

## Send a change

1. Fork the repository and create a branch from `main`, for example `fix/caption-timing`.
2. Set it up (Node.js 22.12 or newer):

   ```bash
   npm install
   npm run setup
   npm run dev
   ```

3. Make your change. Keep it small and about one thing.
4. Check it:

   ```bash
   npm run typecheck
   npm test
   ```

5. Open a pull request to `main`. Say what changed and why, and add screenshots for changes you can see.

## Code guidelines

- Follow the style of the code around your change.
- Editing logic goes in `shared/`, so the editor, the server and the AI behave the same. Every edit is a command in `shared/commands.ts`.
- What you see in the preview should match the export (`server/render/`).
- Desktop-only code goes in `desktop/` or `server/desktop.ts`.
- Do not remove features. Redesigns may move them.
- Add a test in `tests/` for new logic.
- Start new source files with the same two copyright lines the other files have.
- Only add libraries, fonts, images or sounds whose licence allows it, and list them in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The [guide](docs/GUIDE.md) explains how the parts fit together.
