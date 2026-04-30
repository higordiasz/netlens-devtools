# NetLens DevTools Inspector

NetLens is a Chrome DevTools extension for inspecting network traffic in a developer-friendly way. It separates request and response data and provides raw, parsed and preview views for headers, params, cookies, body and auth-related values.

> Status: MVP / portfolio project starter.

## Features

- Custom Chrome DevTools panel named **NetLens**.
- Captures network requests through the official `chrome.devtools.network` API.
- Request views: Headers, Query params, Cookies, Auth hints, Body and Raw.
- Response views: Headers, Cookies, Preview, Body and Raw.
- Body render modes: Text, JSON, Hex, MessagePack placeholder, XML and JavaScript.
- Filters by endpoint/search text, HTTP method, request kind, status family, body type and auth presence.
- Copy request as cURL.
- Sensitive auth-like values are masked in the UI by default.

## Important limitations

Chrome extension network APIs have security and platform limits. This MVP intentionally works as a DevTools panel instead of a popup:

- Requests are captured while DevTools is open.
- If DevTools is opened after the page has already loaded, reload the page to capture all entries.
- Response body access uses `request.getContent()` from the DevTools Network API.
- Request body availability depends on what Chrome exposes in the HAR entry.
- MessagePack decoding is marked as a planned feature in this no-build starter.

## Installation for local development

1. Open Chrome or a Chromium-based browser.
2. Go to `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select this project folder.
6. Open DevTools on any page.
7. Open the **NetLens** tab.
8. Reload the inspected page.

## Project structure

```txt
netlens-devtools/
├── manifest.json
├── assets/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── src/
    ├── devtools/
    │   ├── devtools.html
    │   └── devtools.js
    └── panel/
        ├── panel.html
        ├── panel.css
        └── panel.js
```

## Suggested roadmap

### v0.1 - MVP

- Custom DevTools panel.
- Capture HAR entries.
- Show list of requests.
- Show request/response details.
- Filters and body formats.

### v0.2 - Better inspection

- Add collapsible JSON tree.
- Add search inside body.
- Add response timing breakdown.
- Add request grouping by domain.
- Add export as HAR/JSON.

### v0.3 - Advanced body parsing

- Add real MessagePack decoding using a packaged dependency.
- Add protobuf/gRPC-Web detection.
- Add GraphQL operation extraction.
- Add diff between similar requests.

### v0.4 - Portfolio polish

- Add screenshots and demo GIF.
- Add tests for parser/classifier functions.
- Add CI with lint/test/build.
- Add a GitHub Pages landing page.

## Privacy note

This extension inspects potentially sensitive network traffic. Keep the default masking behavior, avoid remote code, and do not transmit captured data anywhere.
