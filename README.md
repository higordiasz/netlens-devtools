# NetLens DevTools Inspector

NetLens is a Chrome DevTools extension for inspecting network traffic in a developer-friendly way. It separates request and response data and provides raw, parsed and preview views for headers, params, cookies, body and auth-related values.

> Status: MVP / portfolio project starter.

## Features

- Custom Chrome DevTools panel named **NetLens**.
- Captures network requests through the official `chrome.devtools.network` API.
- Responsive panel layout with filters, a scrollable request list and a scrollable inspection area.
- Request views: Headers, Query params, Cookies, Auth hints, Body and Raw.
- Response views: Headers, Cookies, Preview, Body and Raw.
- Body render modes: Text, JSON, Form URL Encoded, Hex, MessagePack placeholder, XML and JavaScript.
- Filters by endpoint/search text, HTTP method, resource type, status family, body type and auth presence.
- Visual badges for HTTP method, status family and resource type.
- Copy request as cURL.
- Export the selected request as JSON or TXT using a browser save dialog.
- Sensitive auth-like values are masked in the UI and exports by default.

## Installation for local development

1. Open Chrome or a Chromium-based browser.
2. Go to `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select this project folder.
6. Open DevTools on any page.
7. Open the **NetLens** tab.
8. Reload the inspected page to capture requests made after DevTools is open.

## How to use NetLens

1. Open DevTools on the page you want to inspect.
2. Select the **NetLens** panel.
3. Reload or interact with the page so requests are captured.
4. Use the toolbar filters to narrow the list by endpoint, method, resource type, status, body type or auth presence.
5. Select a request in the list to inspect request and response details.
6. Use **Copy cURL**, **Export JSON** or **Export TXT** from the selected request header.

## Exporting requests

Select a request and click:

- **Export JSON** to save a structured JSON file with request and response metadata, headers, cookies, body, parsed JSON when available and redacted raw text.
- **Export TXT** to save a readable text report with request headers, query params, cookies, auth hints, body and response data.

Exports use `chrome.downloads.download({ saveAs: true })`, so the browser asks where to save the file. File names are generated from the request method, host, path and current timestamp, then sanitized for local filesystems.

Sensitive values are masked as `[REDACTED]` by default, including values related to `Authorization`, `Cookie`, `Set-Cookie`, `X-Api-Key`, `Api-Key`, `Token`, `Bearer`, `access_token`, `refresh_token`, `password`, `passwd`, `secret` and `sensitive_string_value`.

## Permissions

The extension requests:

- `downloads`: required only for exporting the selected request to a user-chosen local file through Chrome's Downloads API.

NetLens keeps captured data inside the DevTools panel and does not transmit captured traffic anywhere.

## Important limitations

Chrome extension network APIs have security and platform limits. This MVP intentionally works as a DevTools panel instead of a popup:

- Requests are captured only while DevTools is open.
- If DevTools is opened after the page has already loaded, reload the page to capture all entries.
- Response body access uses `request.getContent()` from the DevTools Network API.
- Some request or response bodies may not be available depending on what Chrome exposes in the HAR entry.
- Request body availability depends on what Chrome exposes in `request.postData`.
- MessagePack decoding is marked as a planned feature in this no-build starter.

## Project structure

```txt
netlens-devtools/
|-- manifest.json
|-- assets/
|   |-- icon16.png
|   |-- icon32.png
|   |-- icon48.png
|   `-- icon128.png
`-- src/
    |-- devtools/
    |   |-- devtools.html
    |   `-- devtools.js
    `-- panel/
        |-- panel.html
        |-- panel.css
        `-- panel.js
```

## Suggested roadmap

### v0.1 - MVP

- Custom DevTools panel.
- Capture HAR entries.
- Show list of requests.
- Show request/response details.
- Filters and body formats.
- Export selected requests as JSON or TXT.

### v0.2 - Better inspection

- Add collapsible JSON tree.
- Add search inside body.
- Add response timing breakdown.
- Add request grouping by domain.
- Add HAR export.
- Add optional user-controlled unredacted export mode.

### v0.3 - Advanced body parsing

- Add real MessagePack decoding using a packaged dependency.
- Add protobuf/gRPC-Web detection.
- Add GraphQL operation extraction.
- Add diff between similar requests.

### v0.4 - Portfolio polish

- Add screenshots and demo GIF.
- Add tests for parser/classifier/export functions.
- Add CI with lint/test/build.
- Add a GitHub Pages landing page.

## Privacy note

This extension inspects potentially sensitive network traffic. Keep the default masking behavior, avoid remote code, and do not transmit captured data anywhere.
