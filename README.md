<div align="center">

<img src="docs/images/logo.png" alt="Cutlino logo" width="110">

# Cutlino

**AI-assisted video editor for creators, on macOS, Windows and the web.**<br>
Multi-track editing, real FFmpeg export, AI background removal and English + සිංහල captions.

[![Website](https://img.shields.io/badge/Website-cutlino.app-1fe87f?style=for-the-badge&labelColor=000000)](https://cutlino.app)
[![Download](https://img.shields.io/badge/%E2%AC%87_Download-macOS_%26_Windows-1fe87f?style=for-the-badge&labelColor=000000)](https://cutlino.app/#download)
[![Star Cutlino](https://img.shields.io/badge/%E2%98%85_Star_Cutlino-1fe87f?style=for-the-badge&labelColor=000000)](https://github.com/nisalgunawardhana/Cutlino)
[![Follow](https://img.shields.io/badge/Follow_me-1fe87f?style=for-the-badge&labelColor=000000&logo=github&logoColor=1fe87f)](https://github.com/nisalgunawardhana)

[![Latest release](https://img.shields.io/github/v/release/nisalgunawardhana/Cutlino?label=release&color=1fe87f&labelColor=000000)](https://github.com/nisalgunawardhana/Cutlino/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/nisalgunawardhana/Cutlino/total?color=1fe87f&labelColor=000000)](https://github.com/nisalgunawardhana/Cutlino/releases)
[![Stars](https://img.shields.io/github/stars/nisalgunawardhana/Cutlino?color=1fe87f&labelColor=000000)](https://github.com/nisalgunawardhana/Cutlino/stargazers)
[![License](https://img.shields.io/badge/license-source--available-1fe87f?labelColor=000000)](LICENSE)

**[🌐 cutlino.app](https://cutlino.app)**

[Examples](#-examples) · [Features](#-features) · [Screenshots](#-screenshots) · [Download](#-download) · [Get started](#get-started) · [Guide](docs/GUIDE.md) · [Contribute](#how-to-contribute) · [License](#-license)

<br>

<img src="docs/images/demo.gif" alt="A video edited and exported in Cutlino" width="720">

<sub>Made in Cutlino: four clips, a title, word-highlight captions and a colour look.</sub>

</div>

---

<div align="center">
<img src="docs/images/editor.jpg" alt="The Cutlino editor with preview and multi-track timeline">
</div>

## 🎬 Examples

You can build videos like these. All three were edited and exported with Cutlino, using free stock footage from [Mixkit](https://mixkit.co).

<table>
<tr>
<td width="33%" align="center" valign="top"><img src="docs/images/show-behind.gif" alt="Title behind you" width="250"><br><b>Title behind you</b><br>Cutlino cuts you out and puts the title behind your head.</td>
<td width="33%" align="center" valign="top"><img src="docs/images/show-product.gif" alt="Product ads" width="250"><br><b>Product ads</b><br>Bold animated titles over your product shot.</td>
<td width="33%" align="center" valign="top"><img src="docs/images/show-captions.gif" alt="Word-by-word captions" width="250"><br><b>Word-by-word captions</b><br>Each word lights up as it is spoken.</td>
</tr>
</table>

## ✨ Features

| | |
|---|---|
| **Editing** | Multi-track timeline, keyframes, transitions, speed ramps, freeze, reverse, green screen, masks |
| **Captions** | English and Sinhala, word highlight, cut video by deleting text, filler-word removal |
| **AI tools** | Background removal, auto-reframe to vertical, face blur, silence removal, auto-enhance |
| **Colour** | Looks, lighting, curves, wheels, HSL, scopes, adjustment layers, LUTs |
| **Audio** | Noise cancellation, voice clean-up, music ducking, built-in sound effects, voiceover |
| **Social** | Style packs for YouTube, TikTok and Instagram, behind-head titles, hooks |
| **Assistant** | Built-in chat, plus Claude and ChatGPT sign-in and an MCP server |
| **Export** | H.264, H.265, VP9 and ProRes up to 4K, with hardware encoding where available |

Editing and export run on your own computer and need **no API key**.

## 🖼️ Screenshots

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/viral.jpg" alt="Viral toolkit"><br><b>Viral toolkit</b><br>One-click style packs, behind-head titles, glow frames and hooks for TikTok, Reels and Shorts.</td>
<td width="50%" valign="top"><img src="docs/images/captions.jpg" alt="Captions"><br><b>Captions</b><br>Auto captions in English and සිංහල, word highlight, many templates, SRT and VTT.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/color.jpg" alt="Colour and light"><br><b>Colour and light</b><br>Cinematic looks with before / after compare, curves, wheels, HSL, scopes and LUTs.</td>
<td width="50%" valign="top"><img src="docs/images/text.jpg" alt="Text and graphics"><br><b>Text and graphics</b><br>Ready-made titles, lower thirds and social text with 40 fonts.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/audio.jpg" alt="Audio studio"><br><b>Audio studio</b><br>Noise cancellation and voice clean-up with tick boxes, music ducking, sound effects, voiceover.</td>
<td width="50%" valign="top"><img src="docs/images/chat.jpg" alt="AI chat"><br><b>AI chat</b><br>Ask Cutlino, Claude or ChatGPT to edit. You preview every change before it is applied.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/export.jpg" alt="Export"><br><b>Export</b><br>Platform presets up to 4K in H.264, H.265, VP9 or ProRes.</td>
<td width="50%" valign="top"><img src="docs/images/home.jpg" alt="Projects"><br><b>Projects</b><br>Autosave, version history and an English + Sinhala workflow.</td>
</tr>
</table>

## Get started

You need [Node.js](https://nodejs.org) 22.12 or newer.

```bash
git clone https://github.com/nisalgunawardhana/cutlino.git
cd cutlino
npm install
npm run setup        # downloads fonts and AI models
npm run dev          # opens on http://localhost:5173
```

Add API keys in **Settings** inside the editor, only if you want the AI features that need them:

| Key | Used for |
|---|---|
| [Gemini](https://aistudio.google.com/apikey) | Assistant, Sinhala captions, AI backgrounds |
| [OpenAI](https://platform.openai.com/api-keys) | Whisper captions |

FFmpeg is installed for you. On another computer, run `npm install` and `npm run setup` again instead of copying `node_modules`. For a production run use `npm run build && npm start`.

## 💻 Download

<div align="center">

[![Download for macOS](https://img.shields.io/badge/Download_for-macOS-1fe87f?style=for-the-badge&labelColor=000000&logo=apple&logoColor=1fe87f)](https://cutlino.app/#download)
[![Download for Windows](https://img.shields.io/badge/Download_for-Windows-1fe87f?style=for-the-badge&labelColor=000000)](https://cutlino.app/#download)

macOS on Apple Silicon (M1 or newer) · Windows 64-bit

</div>

Both installers are also on the [releases page](https://github.com/nisalgunawardhana/Cutlino/releases). Open the file and install it. The first time, your computer may show a security warning.

**Install guides:** [Mac](desktop/INSTALL.md#mac) · [Windows](desktop/INSTALL.md#windows) · [on the website](https://cutlino.app/install.html)

## Built with

React · Remotion · Express · FFmpeg · onnxruntime · Electron. How the parts fit together is in the [guide](docs/GUIDE.md).

## How to contribute

Bug reports, ideas and pull requests are welcome.

1. Fork the repository and create a branch from `main`.
2. Make your change, then run `npm run typecheck` and `npm test`.
3. Open a pull request to `main` and say what changed and why.

Forks are allowed only for sending changes back. Read [CONTRIBUTING.md](CONTRIBUTING.md) before you start.

## 👥 Contributors

<a href="https://github.com/nisalgunawardhana/Cutlino/graphs/contributors"><img src="https://contrib.rocks/image?repo=nisalgunawardhana/Cutlino" alt="Contributors"></a>

Started by **[Nisal Gunawardhana](https://github.com/nisalgunawardhana)** · [Website](https://nisalgunawardhana.com) · [LinkedIn](https://www.linkedin.com/in/nisalgunawardhana/) · [YouTube](https://www.youtube.com/@nisalgunawardhana) · [X](https://twitter.com/thenisals)

## 📄 License

Copyright © 2026 Nisal Gunawardhana. All rights reserved.

Cutlino is **source-available**, not open source in the OSI sense. You may read the code and use it for yourself, non-commercially. You may **not** sell it, use it for business, share copies, or put any part of it into another app without written permission. Videos you make with it are yours.

Full terms: [LICENSE](LICENSE) · Parts made by others: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

<div align="center">
<br>
<b><a href="https://cutlino.app">cutlino.app</a></b><br>
<b>Like Cutlino?</b> <a href="https://github.com/nisalgunawardhana/cutlino">Star the repo</a> and <a href="https://github.com/nisalgunawardhana">follow</a> for updates.
</div>
