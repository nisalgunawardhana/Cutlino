# Install Cutlino

## Mac (Apple Silicon: M1 or newer)
1. Open `Cutlino-…-mac-arm64.dmg` and drag **Cutlino** into **Applications**.
2. Open it. macOS will say it cannot check the app, because it has no paid Apple certificate.
3. Open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**. This is needed only once.

## Windows (64-bit)
1. Run `Cutlino-…-win-x64.exe`.
2. If Windows shows “Windows protected your PC”, click **More info → Run anyway**.

## API keys
Click **Settings** and paste your key. Editing and export work without any key.

| Key | Used for | Get it |
|---|---|---|
| Gemini | Cutlino assistant, Sinhala captions, AI backgrounds | https://aistudio.google.com/apikey |
| OpenAI | Whisper captions | https://platform.openai.com/api-keys |

## Claude or ChatGPT chat
Install Claude Code or Codex on the computer, then open **AI chat** and sign in. No key is needed.

## Where your work is saved
- Mac: `~/Library/Application Support/Cutlino/data`
- Windows: `%APPDATA%\Cutlino\data`

Updating or removing the app does not delete this folder.
