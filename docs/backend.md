# Backend

The Go code is split into packages that each depend only on the ones below:

```
main.go          starts Wails, reads --config
services/        Wails calls and application orchestration
internal/live    a session: packets → rows, status, frames
internal/link    network I/O only
internal/itv     the wire encoding
internal/config  config folder, settings, device profiles, name cache
internal/logfile SD-card .bin logs → CSV, resampled tables, CSV loading, column encoding
internal/logdata one-time table ownership and streaming HTTP delivery
internal/fileserver HTTP client for the logger's file server
internal/calib   calibration maths
cmd/iltm-sim     a fake logger for testing
```

## main.go

`--config <dir>` (or `--config=<dir>`) is parsed by hand instead of with the
`flag` package because the OS can pass extra arguments to GUI apps (e.g.
`-psn_…` on macOS), which `flag` would reject.

## services

`LiveService` connects to one device at a time and streams its data. Event
names: `live:frame`, `live:status`, `live:channels`; they're registered with
`application.RegisterEvent` so the generated bindings are typed.

- On start-up it connects to the device in `settings.yaml`, but a busy port
  or missing profile doesn't stop the app opening; the UI shows the problem
  and lets the user pick again.
- `Connect` saves the chosen device in `settings.yaml`.
- `Reload` re-reads all config and reconnects.
- The `emitter` type forwards session output to Wails events.
- `target()` gives other services the selected profile, the device's address
  (from the live session, else the profile's `address`) and the logs folder.

`LogService` backs Logs, Viewer and Maintenance.

- The local session library in `internal/sessionlibrary` stores session metadata, revision history, source file references and original recording bytes in SQLite under `<config>/library/sessions.db`. `library/assets` retains a working copy. Folder reconciliation imports new finalized CSV files and tracks their physical paths. `ImportSession`, `ReplaceSession`, `Sessions`, `SessionHistory`, `OpenSession`, `TrashSession`, `RestoreSession`, `SelectSessionRevision`, and `InspectSession` expose the library. The Viewer receives columns through `Load` and the one-time data URL. Viewer comparison loads recordings separately and saves only trace selections.

- The same database holds versioned maintenance records in `maintenance_revisions` and disposable reports in `maintenance_usage`. `SaveMaintenance` validates a complete edit and rejects stale versions in a transaction. `MaintenanceHistory` and `MaintenanceVersion` expose past edits. Each report references a session and revision. The query for `Maintenance` selects active revisions and their summaries without loading recording bytes.
- A single background worker in `services/maintenance.go` processes missing reports after a folder scan, a maintenance edit or a request for pending data. Its cache key covers the asset, calculation version, vehicle, calibration profile, condition rules and relevant time boundaries. `RecalculateMaintenance` clears only reports. `internal/logfile.ReadMeasurements` reads the original samples without filling gaps or resampling. `internal/maintenance` integrates intervals and splits them at installation, removal and service times. See the [maintenance workflow](user-guide.md#track-maintenance).

- `RemoteLogs` sends the profile's `fileserver.enable` command (once per
  device), then lists `.bin` and `.csv` files. It retries the listing for a few seconds
  because the logger's HTTP server takes a moment to start.
- `Download` saves each file into `logs_dir`; for `.bin` files it runs
  `logfile.Convert`, which writes the long CSV and the `_Normalized.csv`
  (100 Hz). `.csv` files are kept as they are. Progress goes out as
  `logs:progress` events.
- `FinishRemote` sends `fileserver.disable`. While the file server is on the
  firmware stops logging and disables CAN, so this is called when the Logs
  tab closes and when the app shuts down.
- `Load` reads a new or changed file once. The library archives the same bytes
  that `logfile.LoadBytes` parsed, and the Viewer gets the resulting table.
  An unchanged or missing source opens the selected revision from SQLite.
  `OpenSession` and `InspectSession` parse stored bytes directly using the
  original extension, even if the session has been renamed. Viewer loads use
  the selected profile's renames, calibrations, `combine` list and `csv_rate_hz`.
  The service returns metadata (name, rows, channel names and units, and
  a processing note) plus a one-time `dataUrl`. `internal/logdata.Store` retains the table
  and streams little-endian float64 columns (relative time in seconds, then each
  channel) when that URL is fetched. A 64 KiB scratch buffer replaces the former
  full-size encoded copy. The URL is consumed before streaming, so concurrent
  fetches cannot both claim it. At most two pending tables are kept; registering
  a third clears the older pending transfers. Shutdown clears pending tables.
  `LogDataMiddleware` only adapts this handler to Wails. Encoding and transfer
  ownership can be tested without starting the app. Failed writes stop encoding;
  the declared length and frontend size check reject incomplete data. Canceled requests stop at the next chunk. This protocol
  avoids base64 JSON and preserves float64 GPS precision.
- `LocalLogs`, `ConvertLocal`, `PickFile` (native file dialog),
  `SaveCSV` (native save dialog, then writes the text it was given),
  `LogsFolder`, `OpenLogsFolder`.

`AssetMiddleware` chains the two handlers that answer frontend `fetch`/image
requests before the embedded assets do: the log column transfer above, then
the map tile server (`NewMapTiles`, see [internal/maptiles](#internalmaptiles)).
`LiveService.Info` carries the merged list of map sources (`MapSources`) so
the frontend can offer them; a bad entry in `map_sources` is reported in
`SettingsError`.

`LiveService.SavedTracks`, `SaveTrack`, `LoadTrack` and `DeleteTrack`
(`services/presets.go`) keep the simulator's saved tracks as
`<config>/tracks/<name>.json`. They share one small file library with the
setups (`presets/`): the same name cleaning, 4 MB limit, JSON check and
write-then-rename. The backend does not look inside the files.

`LiveService.LoadSession` and `SaveSession` read and write
`<config>/session.json` through the same library. `LoadSession` returns an
empty string when there is no file yet. The frontend owns the content (see
[Setups](frontend.md#setups-statesetupts-statesessionts-componentssetupsdialogtsx-servicespresetsgo)).

`LiveService.FindTracks(query)` and `LiveService.TracksNear(lat, lon)`
(`services/tracks.go`) are the simulator's online track lookups, backed by
[internal/tracks](#internaltracks). `Info.TrackSearch` tells the frontend
whether lookups are on at all (`Online`) and whether a geocoder is set
(`ByName`).

## internal/itv

The ID-Type-Value encoding from `Firmware/ILTM_Module/ITV.h`: every field is
`[id u8][type u8][value]`, multi-byte values little-endian.

| Type | Value |
|---|---|
| `0x00` name | `[len u8][utf-8]`; registers a name for the id |
| `0x01` u8, `0x02` u16, `0x03` u32, `0x08` u64 | integers |
| `0x04` f32 | float |
| `0x05` string | `[len u8][utf-8]` |
| `0x06` bool | 1 byte |
| `0x07` command | u8 command enum |

- `Field.Num` holds every non-string value as a float64 (bool is 0 or 1).
  `Field.Int` keeps the exact integer, which `Num` can't for u64 > 2^53.
- `Decode` returns the fields decoded before a malformed one plus an error,
  matching how the firmware and the old Python decoder stop at the first bad
  field.
- Names longer than 255 bytes are cut by `AppendName`.
- Zero padding decodes as empty id-0 names. That is why padding command
  packets to 256 bytes is safe for the firmware (see `pad_to` below); a test
  checks it.

## internal/link

Network I/O only: the UDP telemetry listener, discovery and one-shot TCP
commands.

### ListenUDP / Listener

- The bind happens before `ListenUDP` returns, so a busy port (e.g. the old
  Python app still running) is reported straight away.
- Each datagram is copied out of the reusable read buffer before being sent
  on, so the next read can't overwrite it.
- The reader has a separate stop channel so `Close` can't deadlock when the
  consumer has stopped reading.
- `Close` waits until the socket is really closed, so the next session can
  bind the same port immediately (tested by `TestRestartRebindsSamePort`).

### Discover

- Opens a fresh socket on a random port. The firmware replies to the
  request's source port, so no fixed local port is needed.
- Sends to 255.255.255.255 **and** to each network's directed broadcast
  address (`broadcastAddrs`): on machines with several adapters, common on
  Windows, 255.255.255.255 only goes out of one of them.
- Reads replies until a 1 s read deadline, so it can never hang.

### SendCommand

Opens a TCP connection, writes the payload (zero-padded to `padTo` if larger)
and waits for the device to close the connection, like the Python app. A read
timeout counts as success: the device acted on the command but never closed.

## internal/live

Turns packets from one device into rows and hands them to the UI at a fixed
frame rate. The data model and goroutine layout are in
[architecture.md](architecture.md); details here.

- **Reserved ids:** the firmware reserves 0–9. Id 0 is `Time_tx` (the
  sender's clock); a packet with id 1 is a command (time-sync request) and is
  dropped, since it shares the port but isn't data.
- **Unknown ids:** the field is skipped but the rest of the packet is kept.
  The Python app dropped the whole packet. The app then asks the device to
  resend names (`requestNames`), at most every 2 s and one request at a time.
- **Names:** learned from name packets, overridden by `rename`, cached to
  `cache/<device>.names.yaml` every 2 s when changed. Id 0 defaults to
  `Time_tx`.
- **Calibration:** applied by channel name. NaN or infinite results are
  dropped from the row.
- **Computed channels** (as in the old app): `Time_rx` (receive time, ms),
  `RX_INT` (gap since the previous data packet, ms), `TX_INT` (gap in
  `Time_tx`). `combine` entries add hi + lo whenever either half arrives;
  the firmware splits GPS doubles into two floats.
- **Device address:** from discovery, else the packet source, else the
  profile's `address`. Name requests go there.
- **Only the profile's device is used** (`only_from_device`, default true when
  discovery is on or an address is set). Discovery requests don't name a
  device, and every device answers any request and then sends its data to
  whoever asked, so with the car and a UNO Q on one network their packets
  would mix. Packets from other senders are counted in `Status.Ignored`;
  until the device is found nothing is accepted and the UI says "Looking for
  device".
- **Rediscovery:** after the device is found, discovery repeats every 15 s.
  That keeps the device sending here if its address changes or it restarts.
  The cost: it also takes the stream from any other laptop watching the same
  device. Fixing that needs devices to check an id in the request.
- **Status states:** `listening` (no data yet), `receiving`, `stale` (no
  packet for `stale_after_s`), `error`, `stopped`.
- **Backup log** (`Options.RecordDir`, set from `live_backup` and
  `logs_dir`): every row the hub sends is also written to
  `<recording start UTC>_live_<profile id>.csv` (`-2`, `-3`, … if the name is
  taken) in the same long CSV format as a converted `.bin`, so the Logs tab
  and Viewer open it like a downloaded log. Values are the uncalibrated
  device values, so the profile's current calibrations and `combine` entries
  are applied when it is loaded; computed channels (`Time_rx`, `RX_INT`,
  `TX_INT`, `RX_DELAY`) aren't stored. Timestamps are the row times the Live
  tab plotted, in ms from the first recorded row, so a device restart doesn't
  break the time axis. The file is created at the first data row, flushed
  every 0.5 s (a crash loses at most that much) and closed by `Stop`. If it
  can't be written, the status shows the error and the backup stops for that
  session; live data is unaffected. `Session.SetRecordDir` turns it on or
  off while connected (`LiveService.SetLiveBackup`, which also saves
  `live_backup`); turning it on starts a new file, and `Status.Recording` is
  the file being written.
- `Start` returns an error immediately if the port is busy. `Stop` waits
  until the port is free again.

## internal/logfile

Reads the ILTM's SD-card logs (`Firmware/ILTM_Module/DataLogger.h`, version 2)
and any CSV log, and turns them into CSVs and tables for the viewer.

### Decoding `.bin`

- **Header:** `0xDEADBEEF`, version byte, signal count, then `[id][len][name]`
  per signal. Only version 2 is read (what the current firmware writes); the
  version 1 logs in the Archive aren't supported.
- **Body:** COBS frames ending in `0x00`, each holding up to 56 nine-byte
  entries (`u32 ms`, `u8 id`, `f32`) plus a CRC32 of the entry bytes. A frame
  that fails COBS, length or CRC checks is skipped; the rest is still read.
- **CRC:** the firmware feeds `esp_crc32_le` a seed of `0xFFFFFFFF` and XORs
  the result with `0xFFFFFFFF`, which is CRC-32 with initial value 0 and no
  final XOR: `^crc32.Update(0xFFFFFFFF, crc32.IEEETable, data)`. The Python
  app XORed the standard CRC with a constant, which only matches full
  56-entry blocks.
- `Encode` writes the same format; the tests and the simulators use it.

### The two CSVs made from a `.bin` (`Convert`)

- `<name>.csv` — the long CSV the Python app made (`Recorder` writes live
  backup logs in this format too):
  `timestamp_ms,id,signal,value`, one row per logged value, names after the
  profile's `rename`, `UNKNOWN_<id>` for ids missing from the header. Values
  are **as logged** (no calibration) and written with the shortest decimal
  that reproduces the float32 exactly. Python wrote 4 decimals, which cut GPS
  to about 11 m.
- `<name>_Normalized.csv` — one column per channel on an even time grid
  (`csv_rate_hz`, 100 by default). Calibrations from the profile are applied
  and `combine` channels (full-precision `PosLat`, `PosLong`, `PosAlt`) are
  added, so values match the live view. Logged channels are written at
  float32 precision; combined channels at full float64 precision.

`Normalize` interpolates linearly in time between each channel's samples and
holds the first/last value at the edges. Columns are sorted by name; two ids
with the same name become `Name_<id>`; where several samples share a
timestamp the last one wins. The Python version reindexed onto the grid and
kept only samples that landed exactly on a grid timestamp, then interpolated
by row position; this uses every sample and interpolates by time. A log whose
timestamps would need more than 5 million grid rows (bad timestamps) is
rejected instead of exhausting memory.

### Loading for the viewer (`Load`)

| File | What happens |
|---|---|
| `.bin` | decoded, renamed, calibrated, combined and resampled like `_Normalized.csv` |
| long CSV (`timestamp_ms,id,signal[_name],value`) | calibrated, combined and resampled |
| any other CSV | used as is: first column is time, the rest are channels |

Calibrations are only applied to the first two, which hold raw logged values;
a wide CSV such as `_Normalized.csv` has already been processed.

For an unquoted CSV body in memory, the loader splits large inputs at line
boundaries across up to four workers. Workers fill separate ranges and the
loader merges them in file order before sorting or interpolation. For long CSVs,
this keeps the last reading at a duplicate timestamp. Quoted input and streaming readers
use Go's CSV reader so a quoted field can span lines.

Wide CSVs are read leniently because the Archive holds several layouts:

- **Delimiter:** comma, tab or semicolon, whichever the header uses most.
  With semicolons, decimal commas (`90,25`) are accepted, as Excel writes them
  in many locales. A byte-order mark is ignored.
- **Columns:** empty names become `Column N`, duplicates get ` (2)`, ` (3)`.
  Columns with no numbers (e.g. `source`) are dropped. Empty cells are filled
  from the previous value, then the next.
- **Units row:** a non-numeric row straight after the header is read as
  units and shown in the viewer.
- **Time:** numbers or ISO date-times. Milliseconds if the values are epoch
  milliseconds (above 1e11), the header contains "ms", the units row says
  `ms`, or the times are ISO; otherwise seconds. Rows are sorted by time.
- **Broken time columns:**
  - If the times mix two clocks (some seconds-since-boot, most epoch ms),
    only rows on the majority clock are kept.
  - Rows outside Tukey's fences — more than 3 interquartile ranges beyond the
    middle half, with at least a minute of slack — are dropped as corrupt.
  - If the time column has fewer distinct values than 1% of the rows (the
    Log46 files were exported with float32 epoch ms, leaving 2–4 distinct
    values), rows are shown in file order and the time axis counts rows.

  Each of these sets `Table.Note`, which the viewer shows next to the file
  name.

Tests: frames built with a literal port of the firmware's COBS and CRC code;
`Encode` byte-identical to that; normalization, calibration, combining,
precision of the written values, the row limit, `Convert`, every CSV layout
found in the Archive (including the broken time columns), and error cases.

## internal/fileserver

Client for the logger's HTTP server (`Firmware/ILTM_Module/FileServer.h`):
`List` (`GET /files?dir=`) and `Download` (`GET /download?name=`). The
firmware adds the leading `/` to `name` itself, so it is sent without one.
Names in the listing are reduced to the base name because older ESP32 cores
return full paths. Downloads go to a `.part` file that is renamed when
complete, and a short body is treated as an error.

## internal/maptiles

Fetches and keeps the imagery the track maps draw under the GPS trace. The
webview never talks to a tile server itself: it asks the app for
`/maptiles/<source>/<z>/<x>/<y>` and `Server.Middleware` answers from disk or
downloads the tile once. That keeps tiles available offline, lets the app send
one identifying `User-Agent`, and keeps third-party addresses out of the
frontend.

- `Source` is one tile server: id, menu name, URL template, deepest zoom and
  attribution. `Defaults` returns the two built-in ones (`satellite`, USGS
  NAIP Plus imagery through its `exportImage` endpoint, and `streets`,
  OpenStreetMap). `Merge` adds the user's `map_sources`, replacing a built-in
  source with the same id and collecting validation errors without dropping
  the valid entries. The URL is not sent to the frontend (`json:"-"`).
- `TileURL` fills `{z}`, `{x}`, `{y}` and `{bbox}`. `{bbox}` is the tile's
  Web Mercator (EPSG:3857) extent, which is how servers without a tile scheme
  (ArcGIS `exportImage`, WMS) are addressed.
- A request is checked before anything is fetched: the source must exist, the
  coordinates must be plain whole numbers inside the map and no deeper than
  the source's `max_zoom`. Anything else is a 404, so the handler cannot be
  used to reach other paths or hosts.
- A tile is stored as `<dir>/<id>/<z>/<x>/<y>.tile` (temp file + rename) and
  served from there from then on; `X-Tile-Cache` says `hit` or `miss`.
- Downloads of the same tile are shared, at most four run at once, a response
  must be an image of at most 4 MiB, and a failed tile is not retried for
  60 s so an offline laptop doesn't hammer the network. Failures are never
  written to disk.

`Dir` and `Sources` are functions so the server always uses the current config
folder and settings after a reload.

Tests use an `httptest` upstream: one download then disk hits, bad requests
never reaching the upstream, failures neither cached nor retried at once, the
`{bbox}` arithmetic, and `Merge`.


## internal/tracks

Finds race track outlines in OpenStreetMap for the simulator. It is the only
other place the backend reaches the internet, and only when a search button is
pressed.

- `Finder.Near` asks an Overpass server for every way tagged
  `highway=raceway` within 3 km of a position
  (`way["highway"="raceway"](around:3000,lat,lon);out tags geom;`).
  `Finder.Search` first asks the configured Nominatim-style geocoder for the
  place (`?q=…&format=jsonv2`), then runs the same Overpass query over each of
  the first four places' bounding boxes (padded by 0.003°, or the 3 km circle
  when the box is larger than 0.15°) and returns the first place that has
  tracks. With no geocoder configured it returns `ErrNoGeocoder`.
- `Config` is the `track_search` block of the settings. `Servers` returns the
  Overpass servers in order (the built-in public pair when the key is absent;
  an explicit empty list turns lookups off); `Validate` rejects addresses that
  are not `http(s)`.
- `fetch` is the one place requests are made. It answers from
  `track-search/<hash>.json` in the config folder when that file is under 30 days
  old, otherwise waits until 1.1 s have passed since the previous request,
  sends the app's `User-Agent`, gives each server 15 s to answer (a whole
  search is cut off after 40 s, so a dead connection does not leave the page
  waiting), reads at most 8 MB and saves a valid JSON answer. A 403, 406 or 429 is returned as a refusal and that server is left
  alone for 30 s; a failing Overpass server is skipped in favour of the next
  one. These rules exist to
  meet the public servers' usage policies (see
  [configuration.md](configuration.md#track-search)); keep them when changing
  this code.
- `Stitch` turns the mapped pieces into whole tracks. Ways are cut wherever
  another way starts, ends or crosses, so pieces only meet at their ends; the
  longest unused piece is then extended at both ends, at a fork taking the
  straightest continuation with a small preference for the same name, until
  it closes on itself or runs out. Pit lanes (`service=pit_lane`,
  `raceway=pit_lane` or a name containing "pit lane") are left out, tracks
  shorter than 60 m are dropped, and the result is sorted closed loops first,
  longest first. A closed track's points do not repeat the start.

Tests use a local fake of both servers. The code has not been run against the
public Overpass servers from the development environment, which could not
reach them; the geocoder request and answer format were checked against the
public Nominatim server.

## internal/config

See [configuration.md](configuration.md) for the user-facing side.

- `Locate` picks the folder: override (`--config` / `DAWG_CONFIG`), then a
  portable `dawg_config` next to the app, then the user config folder.
- `appDir` is the folder the user sees: the executable's folder, or the
  folder holding the `.app` bundle on macOS.
- `seed` writes missing top-level default files, and offers each built-in
  device profile once: it is copied if missing, and its file name is recorded
  in `cache/offered_devices.txt` so it isn't offered again. A profile added to
  a new version of the app therefore reaches existing config folders, while
  one the user deleted stays deleted. Existing files are never overwritten.
- YAML is decoded with `KnownFields(true)` so typos like `adress:` are
  reported. `LoadProfiles` reports broken files individually instead of
  failing them all; duplicate ids are rejected.
- `SaveDevice` rewrites only the `device:` line of `settings.yaml` so the
  user's comments and layout stay exactly as they were (re-encoding the YAML
  would drop blank lines).
- `OnlyFromDevice` is a `*bool` so "not set" can default to true.
- Writes go through a temp file and rename.

## internal/calib

Matches `Software/src/Calibration_Helpers.py` so constants carry over.

- `Linear`: `value * mult / div + add`, the form the firmware uses for CAN
  signals.
- `Steinhart`: fits `1/T = a + b·ln(R) + c·ln(R)³` through three
  (ADC, °F) points for a thermistor read through a divider with a fixed
  resistor, and converts ADC counts to °F. `thermistorToGround` matches the
  Python default (true). It returns NaN at the ADC rail. The 3×3 system is
  solved by Gaussian elimination with partial pivoting; the test checks the
  coefficients against an independent Cramer's-rule calculation and that the
  `RadTemp` points map back onto themselves.

## cmd/iltm-sim

Pretends to be the ILTM so the app can be tested without the car:

- answers `UGAMS_DISCOVER` on UDP 4999, then sends only to whoever asked;
- sends ITV telemetry (float32 values, id 0 = ms since start) to UDP 5002 and
  the name list every 10 s;
- accepts one command per TCP connection on 2002, reading up to 256 bytes or
  1 s like the firmware, and resends names on `Name_Sync_Req` (3);
- generates three 60 s logs in a temp folder at start-up and serves them
  like the firmware's file server on `-http-port` (default 80) while
  command 6 is on.

Signal ids and names follow the ILTM's vehicle config. Ids 111 and 113 copy
the firmware's naming mistake (`PosLat_L`) so the app's rename fix gets
exercised. `RadTemp` is sent as raw ADC counts so the calibration is used.

## Editing profiles (internal/config/edit.go)

`SaveChannel` and `SaveCar` edit a profile as text rather than decoding and
re-encoding it, because re-encoding would drop the comments and the aligned
hand formatting the shipped profiles rely on. They find the top-level
section, then the entry by key (decoded with YAML so quoted keys match),
replace or insert one line, and decode the result with `KnownFields` before
writing it atomically (temp file + rename). `LiveService.SaveChannel` and
`SaveCar` then reload the profiles and pass the new calibrations to the
running session, which swaps its converters inside the hub goroutine.

`internal/config/stock/` holds what every build comes with besides the
default config files, embedded and never copied into the config folder as
is: `car.yaml` (the G26 car values, `StockCar`), `setup.json` (the parts of
the original view that differ from the frontend's defaults: the sample's
start/finish line and the shock dyno table, `StockSetup`)
and `run-1-sample.csv.gz`. `seed` calls `seedSample`, which unpacks the
sample log into the logs folder once per config folder and records that in
`cache/offered_sample.txt`; a failure there does not stop the app.
`LiveService.Info` carries the stock car as `StockCar` next to the
profile's own `Car`, and `LiveService.Stock` returns the stock setup and the
sample log's path, or an empty path when the file is not there. The profile
is not changed: the frontend decides which value to use.

`ReadCarFile` (`config.ParseCar`) is the Car tab's import: it takes the text
of a device profile, or of a file holding only car values, and returns its
`car:` block. The block is decoded strictly, so a misspelt key is an error
rather than a value quietly left out, and nothing is written.

`SaveCar` writes every `car:` key the Car tab owns, leaving out the ones that
are 0 so the profile stays short, and writes the torque curve as one
`torque: [[rpm, nm], ...]` line. A curve with a non-finite number, an RPM of
0 or less, or a negative torque is refused before the file is touched. Tire
coefficients are written as one `tire: {name: value, ...}` line in name
order; a name that is not a short lowercase word or a non-finite value is
refused the same way.

`ViewerLog.Source` says whether a log was a `.bin`, a long CSV (both get the
profile's calibrations when loaded) or a wide CSV (loaded as it is). The
Viewer uses it to decide how to apply a calibration saved while a log is open.

## Column delivery (internal/logdata and internal/logfile/columns.go)

`LogService.Load` is responsible for file/profile selection and returned metadata.
It transfers ownership of the loaded table to `logdata.Store.Add`; callers must
not modify the table after registration. The store is independent of Wails and
uses its own mutex only to register or claim tables. Encoding happens after the
lock is released. Other asset requests pass through to the next HTTP handler.

`Table.ColumnBytes` describes the wire length. `Table.WriteColumns` writes bounded
chunks, preserves the existing bit representation for channels, and reports
writer failures or short writes. Input columns must already be aligned by the
loader. No new parsing, rename, resampling, or retention policy is introduced.
