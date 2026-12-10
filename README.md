# Sivuraimo Local Translator

Chrome/Chromium extension for translating and working with selected text through a local LM Studio server.

The extension sends selected text or screenshots to a local OpenAI-compatible endpoint, so no cloud API key is required.

## Features

- Chat in Chrome's side panel: one thread for translations, screenshots and follow-up questions that survives closing the panel.
- Translate, explain or summarize selected text on any regular web page; the answer lands in the side panel.
- Attach images and text files to a message: file picker, paste (⌘V), drag & drop, or capture an area of the page.
- Capture an area of the page and translate it, explain what is on it, extract its text, or ask in chat.
- Translate visible text from images via the image context menu.
- Answers render as Markdown; copy an answer or save the whole chat as a Markdown file.
- Works with LM Studio (local) or Anthropic Claude Haiku; settings live in the side panel.

## Requirements

- Google Chrome or another Chromium-based browser.
- [LM Studio](https://lmstudio.ai/) with Local Server enabled.
- A local model loaded in LM Studio. Current configured model: `qwen/qwen3.5-9b`.
- For image translation and screenshot analysis, use a vision-capable model.

Default endpoint:

```text
http://127.0.0.1:1234/v1/chat/completions
```

## Installation

1. Clone or download this repository.
2. Open `chrome://extensions`.
3. Enable `Developer mode`.
4. Click `Load unpacked`.
5. Select this project folder.
6. Open LM Studio, go to `Local Server`, load a model, and click `Start`.

## Usage

Click the extension icon to open the side panel. Then:

1. Select text on a page and click `Translate`, `Explain`, or `Summarize`. The side panel opens with the answer.
2. Ask follow-up questions in the panel. Attach images or text files with `+`, paste a screenshot, or drop a file.
3. Click the capture button in the composer to grab an area of the page and attach it to your next message.

For images: right-click an image and choose `Translate image`.

For screen capture with quick actions: right-click the page and choose `Capture area…` (or press `Alt+Shift+S`), select an area, then choose `Translate`, `Explain`, `Extract text`, or `Ask in chat`.

Use the pencil button for a new chat and the download button to save the chat as Markdown. Shortcuts can be changed in `chrome://extensions/shortcuts`.

## Settings

Open the gear in the side panel to configure:

- `Model`: LM Studio (local) or Anthropic Claude Haiku (needs an API key, stored only in this browser).
- `LM Studio port`: default is `1234`.
- `Target language`: Russian, Ukrainian, English, German, French, or Spanish.

## Permissions

The extension uses:

- `activeTab`, `tabs`, and `scripting` to inject the content script when needed and read the active page title.
- `sidePanel` for the chat panel.
- `storage` to save settings and keep the current chat while the browser session lasts.
- `contextMenus` to add image translation and area capture to the right-click menu.
- `<all_urls>` because the content UI works on pages where the user selects text or captures an area.
- `localhost` and `127.0.0.1` to call the local LM Studio server.

## Development

This project has no build step. Edit the files directly and reload the unpacked extension in `chrome://extensions`.

Main files:

- `manifest.json`: extension manifest.
- `background.js`: model requests, streaming responses, side panel opening, request inbox, context menus, screenshot capture.
- `sidepanel.html`, `sidepanel.css`, `sidepanel.js`: the chat panel and settings.
- `content.js` and `content.css`: in-page action bar over selected text and the area-capture overlay.
- `vendor/`: `marked` (Markdown) and `DOMPurify` (sanitizing), with their licenses.

## Notes

- The extension expects an OpenAI-compatible chat completions API exposed by LM Studio.
- The model name is currently hardcoded in `background.js` as `qwen/qwen3.5-9b`.
- Some browser pages such as `chrome://extensions` do not allow content script injection.
- Requires Chrome 116 or newer (side panel API).
- Image translation requires a model that supports image input.

## License

MIT
