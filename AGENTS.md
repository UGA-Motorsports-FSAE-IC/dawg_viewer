# Agent guidance

Dawg Viewer is the UGA Motorsports desktop app for live car telemetry and log analysis: a Go backend and a React frontend joined by Wails v3. It runs at the track on whatever laptop is there, so speed and never losing data matter more than new features.

## Rules for GitHub, Linear and commits

- Before performing any write action on GitHub or Linear, show the exact proposed action and content and wait for explicit approval. This includes creating or editing PRs, issues, reviews, comments, labels, assignments, statuses, and responding to messages. Read-only inspection is allowed without approval. A general request to investigate or prepare work is not approval to publish it.
- **A push or merge to `main` publishes a public release.** Commit work to `dev` and do not leave branches named after an agent. Merge `dev` into `main` only when asked for a release.
- `dev` has no CI on push; only pull requests run the tests. Run `just test` yourself before pushing.
- Commit as the person you work for, using their git identity. Do not add an agent as author or co-author, and do not add "generated with" lines or session links.
- Linear's free tier limits the number of issues, so read it but avoid creating issues. The planned features are in the "Dawg Viewer" project's Design Overview document; bugs are GitHub issues.

## Where things are

| To change | Look in | Read first |
|---|---|---|
| Network, decoding, live session | `internal/link`, `internal/itv`, `internal/live` | [architecture](docs/architecture.md), [device protocol](docs/device-protocol.md) |
| Log formats, loading, the saved session library | `internal/logfile`, `internal/logdata`, `internal/sessionlibrary`, `services/logs.go` | [backend](docs/backend.md) |
| Settings, device profiles, calibration | `internal/config`, `internal/calib` | [configuration](docs/configuration.md) |
| Calls between Go and the UI | `services/`, registered in `main.go` | [backend](docs/backend.md) |
| Live tab | `frontend/src/live` | [frontend](docs/frontend.md) |
| Viewer tab, laps, math channels | `frontend/src/viewer`, `frontend/src/analysis` | [frontend](docs/frontend.md) |
| Drawing plots, dots and maps | `frontend/src/plot` | [frontend](docs/frontend.md) |
| Vehicle simulator | `frontend/src/analysis/sim` (maths), `frontend/src/sim` (pages) | [frontend](docs/frontend.md) |
| Maintenance tab | `internal/maintenance`, `services/maintenance.go`, `frontend/src/maintenance` | [backend](docs/backend.md), [frontend](docs/frontend.md) |

How data moves:

- **Live:** the logger sends UDP packets. Go decodes and calibrates them into sparse rows and sends a batch 20 times a second as a `live:frame` event. `LiveStore` turns the rows into `Float64Array` columns, which plots and readouts read directly.
- **Logs:** Go parses a `.csv` or `.bin` and offers its columns once at a URL. The frontend fetches one `ArrayBuffer` and uses views into it as channels, without copying. Laps, math and simulated channels are added in the frontend.

## Commands

| Task | Command |
|---|---|
| Install dependencies | `just install` |
| Run with simulated telemetry | `just simulate` |
| Every test and check | `just test` |
| Go only, or one package | `just test-go ./internal/live` |
| One frontend test file | `npm --prefix frontend run test -- src/plot/sync.test.ts` |
| Regenerate the committed `frontend/bindings` after changing a Go service | `just bindings` |
| Format | `just fmt` |

- Go embeds `frontend/dist`, so the root package compiles only after `npm --prefix frontend run build`.
- On Linux, `services` and the root package need GTK 4 and WebKitGTK 6 (`libgtk-4-dev libwebkitgtk-6.0-dev pkg-config`).
- Without `just` or a display, build the frontend, then `go build -tags server,production -o bin/dawg-server .` and run it with `WAILS_SERVER_PORT=8101 bin/dawg-server --config <scratch folder>`. This serves the real app to a browser, which Playwright can drive.
- Always pass a scratch `--config` folder when testing. The default one holds a person's recordings and settings.

## Before changing code

- Read the relevant implementation, tests, and nearby documentation first.
- Check `git status` and preserve unrelated, in-progress changes.
- Make the smallest change that fully addresses the request. Do not broaden scope without confirming it with the user.
- Treat existing behavior and public data formats as compatibility contracts unless the task explicitly changes them. That covers device packets, `.bin` and `.csv` logs, YAML settings, `localStorage` keys and the session library's database.

## Implementation

- Prefer clear module boundaries: keep domain logic independent of UI, transport, and global state; keep side effects at application boundaries.
- Favor small, focused functions and modules with explicit inputs and outputs.
- Avoid duplication, hidden coupling, and unnecessary abstractions.
- Handle errors at the boundary where useful context is available. Do not silently swallow failures.
- Consider concurrency, cancellation, repeated user actions, and cleanup for asynchronous work. In Go, one goroutine owns each piece of data; the hub owns all live session state.
- Do not hand-edit generated files (`frontend/bindings`, `frontend/dist`). Use the repository's generation workflow.
- Match the code around you. Comments say why, not what.

## Performance

- Data arriving 20 times a second and cursor moves must not go through React state. Write to the DOM or uPlot from a subscription.
- Draw at most once per animation frame, and nothing that is hidden or off screen (`mountPlot` and `mountCanvas` do this).
- Do not stroke a path with several samples per pixel, or call `fillRect` for each of thousands of dots. Use `denseLines` (`plot/denseLine.ts`) and `createDots` (`plot/dots.ts`).
- Work that scans a whole log belongs in a `useMemo` stage or after the range settles, not in every zoom step.
- Keep log columns as views into the fetched buffer.
- Measure a production build before and after, with a long log, and report the machine and method. Chromium is not enough: the app runs in WebKit on macOS and Linux and in WebView2 on Windows, and canvas costs differ several times between them.

## Testing and verification

- Add or update focused tests for behavior changes and regressions.
- Run the narrowest relevant checks while iterating, then `just test` before handoff when practical.
- For a change to the UI, open the running app, visit the tabs it affects, check the console for errors and take screenshots.
- Report what was actually run and distinguish code failures from environment limitations.

## Documentation and handoff

- Update documentation when user-visible behavior, architecture, setup, or operational expectations change.
- Follow [docs/ai-documentation-guidelines.md](docs/ai-documentation-guidelines.md) when writing or revising project documentation.
- Keep docs accurate to the checked-out branch; avoid documenting plans as implemented features.
- In the final response, state the outcome, affected areas, and verification results concisely. Mention follow-up work only when it is genuinely needed.
