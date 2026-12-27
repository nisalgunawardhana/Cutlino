# Install Cutlino

Also on the website: [cutlino.app/install](https://cutlino.app/install.html)

| Computer | Needs | Download |
|---|---|---|
| Mac | Apple Silicon (M1 or newer), macOS 13 or newer | [Cutlino-mac-arm64.dmg](https://github.com/nisalgunawardhana/Cutlino/releases/latest/download/Cutlino-mac-arm64.dmg) |
| Windows | Windows 10 or 11, 64-bit | [Cutlino-win-x64.exe](https://github.com/nisalgunawardhana/Cutlino/releases/latest/download/Cutlino-win-x64.exe) |

Each download is about 250 MB. The installed app takes about 500 MB. Download only from this repository or cutlino.app.

Cutlino is not code-signed with a paid certificate, so macOS and Windows warn you the first time.

## Mac
1. Open the `.dmg` file and drag **Cutlino** into **Applications**.
2. Open Cutlino from Applications. macOS says it cannot check the app. Click **Done** (not Move to Trash).
3. Open **System Settings → Privacy & Security**, scroll down to **Security** and click **Open Anyway**.
4. Confirm with your password or Touch ID. This is needed only once.

**If macOS says Cutlino “is damaged”:** open **Terminal**, run this, then open the app again. It removes the download warning mark from Cutlino only.

```bash
xattr -dr com.apple.quarantine /Applications/Cutlino.app
```

**Intel Mac:** there is no installer. [Run from source](../README.md#get-started) instead.

## Windows
1. Run the `.exe` file. If the browser says it is not commonly downloaded, open the **…** menu next to it and choose **Keep**.
2. If you see the blue **Windows protected your PC** screen, click **More info**. Only then does a **Run anyway** button appear. Click it.

   <img src="../docs/images/smartscreen.jpg" alt="The Windows protected your PC screen, with the More info link circled" width="360">

   No Run anyway button after More info? Click **Don’t run**, right-click the installer → **Properties**, tick **Unblock** at the bottom of the General tab, click **OK** and run it again. On a work or school computer, you may need to ask the administrator.
3. Choose where to install and finish the setup, then open Cutlino from the Start menu.

**If you see “Smart App Control blocked an app”:** there is no Run anyway button. To install:
1. Open **Windows Security → App & browser control → Smart App Control settings** and turn it **Off**.
2. Run the installer.
3. Turn Smart App Control **On** again.

This lowers protection for your whole PC while it is off, and Cutlino may be blocked again once it is on. Install the latest Windows updates first: older versions cannot turn it back on without reinstalling Windows. If you prefer not to turn it off, [run from source](../README.md#get-started).

## Update
Download the newest installer and install it over the old one. Your projects stay.

## Uninstall
- Mac: drag **Cutlino** from Applications to the Trash.
- Windows: **Settings → Apps → Installed apps → Cutlino → Uninstall**.

## Where your work is saved
- Mac: `~/Library/Application Support/Cutlino/data`
- Windows: `%APPDATA%\Cutlino\data`

Updating or removing the app does not delete this folder.

## API keys
Editing and export work without any key. For the AI features that need one, click **Settings** and paste it.

| Key | Used for | Get it |
|---|---|---|
| Gemini | Cutlino assistant, Sinhala captions, AI backgrounds | https://aistudio.google.com/apikey |
| OpenAI | Whisper captions | https://platform.openai.com/api-keys |

## Claude or ChatGPT chat
Install Claude Code or Codex on the computer, then open **AI chat** and sign in. No key is needed.

## Still stuck?
[Open an issue](https://github.com/nisalgunawardhana/Cutlino/issues) and say your system version and the exact message.
