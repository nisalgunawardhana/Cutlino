# Security Policy

## Supported versions

Only the [latest release](https://github.com/nisalgunawardhana/Cutlino/releases/latest) and the `main` branch get security fixes. Please update before you report a problem.

## Report a vulnerability

**Do not open a public issue.**

1. Go to the [Security tab](https://github.com/nisalgunawardhana/Cutlino/security) and click **Report a vulnerability**. Only the maintainer can read the report.
2. If you cannot use it, send a private message through [nisalgunawardhana.com](https://nisalgunawardhana.com) or [LinkedIn](https://www.linkedin.com/in/nisalgunawardhana/).

Please include:

- what is affected (desktop app on Mac or Windows, or running from source) and the version
- the steps to reproduce it
- what an attacker could do with it

Never send real API keys or private videos.

## What happens next

Cutlino is maintained by one person, so these are aims rather than guarantees: a reply within 7 days, and an update once the report is checked. Please give time for a fix before you share details publicly. You will be credited in the release notes if you wish.

## In scope

- Reading or changing files outside the Cutlino data folder
- Running code through a crafted project, media file or AI reply
- Another website or computer reaching the local Cutlino server
- Leaking saved API keys

## Good to know

- The server listens on `127.0.0.1` only. If you expose it beyond your own computer, set `VIRELLO_API_TOKEN`.
- The desktop app encrypts saved API keys with a secret protected by the operating system (Keychain on macOS, DPAPI on Windows), where available. When you run from source, keys are stored unencrypted in `.env` or in `settings.json` in the data folder.
- Installers are not code-signed with a paid certificate. Download only from this repository or [cutlino.app](https://cutlino.app).
- AI features send the data they need to the provider you choose (Google Gemini, OpenAI, Claude or ChatGPT). Editing and export run on your computer.
