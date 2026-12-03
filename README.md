# Solid Forge

A parametric 3D CAD configurator in the browser: model parts from primitives and cuts, drive them with
user parameters and configurations, configure NCS acoustic products from the built-in library, and
export STEP and STL. A Claude assistant can build or edit designs from a description, a photo or a sketch,
and answers NCS product questions using the app's own selection engines.

## Open it in a browser (no install)

The app in `public/` is plain static files, so GitHub Pages can host it. The workflow in
`.github/workflows/pages.yml` publishes it on every push to `main`. One-time setup: in the repository on
GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**. (On a free GitHub plan the
repository must be public for Pages.) On Pages everything works except the Claude assistant, which needs
the server below.

## Run it with the assistant

Requires Node.js 22 or later.

```bash
npm install
```

```bash
cp .env.example .env   # then put your Anthropic API key in .env
```

```bash
npm start
```

Open http://localhost:3000. The modeller works without a key; only the assistant panel needs one.

### Configuration

| Variable | Default | |
|---|---|---|
| `ANTHROPIC_API_KEY` | – | Turns on the assistant. Kept on the server, never sent to the browser. |
| `ASSISTANT=on` | – | Turn the assistant on using credentials the SDK finds itself (for example after `ant auth login`). |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | |
| `CLAUDE_MODEL` | `claude-opus-5-5` | |
| `CLAUDE_EFFORT` | `medium` | Effort for text requests; photo and sketch requests use `high`. |
| `AI_DISABLED=1` | – | Serve the app without the assistant. |

### Docker

```bash
docker build -t solid-forge .
```

```bash
docker run -p 3000:3000 -e ANTHROPIC_API_KEY=your-key solid-forge
```

## How it is put together

```
server.js              static server + /api/chat (streams Claude replies as SSE) + /api/status
public/index.html      app shell
public/css/app.css
public/js/
  platform.js          storage (IndexedDB), downloads, and the assistant client with its tool loop
  core.js              geometry core: primitives, CSG, STEP/STL/ZIP writers, STEP reader
  ncs-rect-data.js     NCS rectangular attenuator data (SILENCER 5.12)
  ncs-rect-core.js     NCS rectangular selection and performance engine
  app.js               the workspace UI: ribbon, browser, viewport, timeline, library, files, assistant
test/
  smoke.mjs            browser smoke test (Playwright)
  mock-anthropic.mjs   offline stand-in for the Claude API, for testing the assistant path
```

- **Saving.** Designs, folders and large imported meshes are stored in the browser's IndexedDB, so they
  stay on the computer and browser where they were made. Designs from earlier versions that used
  `localStorage` are imported automatically on first run.
- **Assistant.** The browser sends the conversation and the tool definitions to `/api/chat`; the server
  adds the model, effort and limits and streams the reply. When Claude calls an NCS tool
  (`ncs_rect_select`, `ncs_louvre`, `ncs_build_design`, …), the tool runs in the browser against the
  app's own engines and the result goes back in the next turn. Requests use server-side refusal
  fallback, so a declined request is retried on a suitable fallback model in the same call.
- **three.js** 0.147 is bundled in `public/vendor/three`, so the app needs no CDN at runtime (fonts still
  come from Google Fonts and fall back to system fonts offline).

## Test

With the server running:

```bash
npm test
```

The smoke test needs Playwright (`npm i -D playwright`, or a global install with `NODE_PATH` set). It loads the
app, checks for console errors, saves and reloads a design, and exports a STEP zip.
