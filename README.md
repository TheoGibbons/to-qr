# to-qr

Type or paste text and get a QR code you can scan with another device. Handy for moving a URL, password, or snippet from one device to another.

Runs entirely in the browser — nothing you type is stored or sent anywhere.


## Demo

[view the live demo](https://theogibbons.github.io/to-qr/index.html)


## Features

- QR code updates as you type; full UTF-8 (accents, emoji, non-Latin scripts)
- Byte counter against the limit for the chosen error-correction level
- Fullscreen mode (Ctrl/⌘+Enter) that keeps the screen awake while you scan
- Download as PNG
- Works offline and straight from `file://` — no build step, no dependencies to install

## Limits

One QR code holds at most **2,953 bytes** (Low error correction) down to **1,273 bytes** (High). Codes above a few hundred bytes get dense; use Fullscreen and turn up the screen brightness to scan them reliably.

## Run locally

Open `index.html` in a browser, or serve the folder:

```sh
python3 -m http.server 8000
```

## Deploy

GitHub Pages → **Settings → Pages → Deploy from a branch → `main` / `(root)`**.

## Credits

QR encoding by [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) v2.0.4 (MIT), vendored in `vendor/`.
