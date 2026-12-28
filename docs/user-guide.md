# User guide

## The first start

The first time Dawg Viewer runs with no log to go back to, it opens a sample log, `Run-1 sample.csv`, in the Viewer so there is something to look at. It is real data measured on the G26, and a blue **SAMPLE LOG** label stays at the top of the window while it is open so it is not taken for your own session. The app comes with the sheets the sample is shown in, the start/finish line for it, the G26 car values on the Car tab, and the team's shock dyno table on the simulator's Dampers page. The sample is an ordinary file in the logs folder: delete it there and it does not come back.

## Connect to a logger

Join the same network as the logger, start Dawg Viewer, then choose the device at the top of the Live tab. The app discovers supported loggers, reads their channel names, and plots incoming values. Select channels in the list to add them to the active plot. A plot can hold any number of channels. The first two units get the axes on either side; each further unit gets a scale just inside the plot's edge, in its trace's colour. A calibrated channel can be switched to its raw reading, for example throttle as ADC counts instead of 0–100 %: hover the channel in the list and click **raw** (click it again to go back). The value, range bar and plots then show the raw reading, on both Live and the Viewer, and its warning limits are converted so it still warns at the same point. To set the 0 % and 100 % points, open the channel editor, choose Two-point, and use the buttons that fill in the current raw reading while the pedal is released and then fully pressed. Drag the right edge of the channel list to make it wider, which gives long names room and lengthens the range bars; double-clicking the edge resets it. The value of each trace at the plot's right edge, the newest while following, is shown in a tag there. The list shows each channel's newest value with a thin bar under it: the bar spans the channel's warning and critical limits (shaded amber and red) and what the plots show, a tick marks the current value and a grey line the lowest and highest value on screen. A channel past one of its limits turns amber or red and moves to the top of its group; it moves back as soon as it is in range again. Plots shade the part of the scale past a limit amber or red, for the first unit on the plot that has limits. Limits are set per channel: open the channel editor (✎ next to the channel) and fill in the Warning limits boxes, or write them in the device profile. The shipped profiles have none, so until you add some the bars show only the value and the on-screen range. See [Warning limits](configuration.md#warning-limits).

Scroll or pinch on a plot to zoom, use Shift+scroll or a sideways touchpad swipe to pan, or drag horizontally across more than 20 pixels to zoom in. A blue shaded region shows the selected range before you release. A click pins or removes the cursor without zooming. Choose **Resume live** to follow incoming data again. **Track map** adds the track as a panel below the plots: the car on the track with the last two minutes in red, the current, last and best laps, the gap to your best lap at each sector split, and the lap in progress sector by sector against your best sectors. Once a start/finish point is set, the bar under the plots is labelled with the laps as they're completed; click a label to zoom to that lap.

While connected, the app also saves everything it receives to a backup log in the logs folder, named `<date>_<time>_live_<device>.csv` (UTC). If the SD-card log is lost or can't be downloaded, open the backup from the Logs tab or the Viewer like any other log. Use the **Backup log** checkbox at the top of the Live tab to turn it on or off; the change applies right away and is remembered. While a file is being written, its name is shown next to the checkbox. Turning the backup back on starts a new file.

Only one application can listen on the telemetry port at a time. Close the previous logger viewer if Dawg Viewer receives no data.

## Open and analyze a log

### Session library

The Logs tab opens the session library. Choose **Import file…** to add a recording. Recordings opened directly, downloaded from the logger, and finalized CSV files found in `logs_dir` are imported automatically. **Show files** lists each tracked physical path as imported, changed or missing. **Show sessions** returns to recordings. The **Sessions** and **Trash** choices remain visible together. Double-click a session to open its current revision in the Viewer. Select a session to inspect its channels and duration, rename it, replace its recording, or open an older revision from History. Replacement keeps the previous revision available. **Remove** moves a session to Trash, where it can be restored. Use **Files & logger** for the original folder and logger lists. Refresh reports when the list is up to date or has changed.

Open a session in the Viewer and choose **Compare…** to add channels from additional sessions or laps to the existing time plots. Choose elapsed time or lap distance alignment. Distance requires a selected lap with distance data and the Viewer lap overlay enabled. The comparison selection is saved with the Viewer state. Opening a recorded log uses the bytes held in `library/sessions.db`, even after its source CSV has been removed. The `library/assets` folder is a local working copy of imported recordings.

Open a local log from the Viewer or download one from the logger in the Logs tab. The Viewer supports worksheets containing time plots, XY plots, histograms, track maps, spectrum panels, and analysis tools.

- Add channels to the active panel from the channel list. Use worksheets to organize panels; premade sheets create Driver, Engine, and Chassis views.
- Closed a panel or deleted a worksheet by mistake? Choose **Undo** in the message that appears for a few seconds.
- Press `?` for the keyboard shortcuts.
- Click a time plot in Live or Viewer to pin the cursor across linked plots. Click on or close to the yellow line to remove it, or press Escape. Clicking elsewhere moves it.
- On a narrow plot the buttons in its header appear when you point at the header.
- Drag the bottom edge of a plot down to make it taller, or up to make it shorter. It moves in quarter-height steps. The other plots are never squeezed below their normal minimum height, so the sheet scrolls once they no longer fit. Double-click the edge to go back to the usual height. The height is saved with the sheet.
- Set a start/finish line on a track map or at the cursor. To split laps into sectors, choose **Add sectors** on a track map (in the Viewer or on Live) and click the track where each sector should end; click a split again to remove it, or **Clear sectors** to remove them all. The splits are saved with the track.
- A **Sectors** panel (Add panel → Sectors, and on the Driver sheet) shows a lap against a reference lap sector by sector: with laps overlaid, against the ref lap; otherwise the lap under the cursor against the fastest lap. Blue is time gained, amber time lost; click a sector to zoom to it. Below are the theoretical best (your best sectors added up) and every lap's sector times, with the best of each in violet. Without GPS, add lap marks by hand. Lap modes also support separate start and finish lines and standing-start runs.
- Once there are laps, the bar under the plots is labelled with them (Out, L1, L2, …). Click a label to zoom to that lap. Drag the bar to slide along the log, or drag one of its ends to zoom.
- The channel list shows each channel's value at the cursor, with the same range bar as on the Live tab; when overlaying laps, the value is from the reference lap. Limits come from the device profile selected on the Live tab, matched by channel name, so a log from another car may show that profile's limits or none.
- A track map draws the whole session in grey under the laps in view. Turn off **All laps** on the map to show only those laps. The setting is saved with the sheet.
- To save one lap, choose **CSV** next to it in **Laps & stats**. The file has every channel in the channel list, including math and lap channels, with a row of units under the names. Its times count from the start of the whole log. It opens in the Viewer like any other log, where its math, lap and simulated channels then count as measured. Save it outside the logs folder unless you want it added to the Logs tab as a session of its own.
- Select laps and overlay them by distance. Add the Time slip channel to see where a lap gains or loses time against its reference.
- Every channel says where it comes from. In the channel list each one is tagged **measured** (straight from a sensor, as logged; left out while the list is narrower than 320 px, where the other tags are shortened), **filtered** (sensor data with noise removed), **calculated** (worked out from measured data, such as GPS speed, laps and math channels) or **theoretical** (simulated from the Car tab; nothing measured). Anything that is not a raw measurement also carries that word in its name on plots, for example `Lat G · filtered` and `Sim Speed · theoretical`. On the Car tab, a value marked **typical** was filled in by the app and not entered for your car.
- Accelerometer and gyro channels say which way they point, worked out from each log: `+accel −brake` for the forward axis (from speed), `+right −left` or `+left −right` for the sideways axis and yaw rate (from the GPS heading), and whether the vertical axis reads −1 g or +1 g at rest. `Vert G` is 1 at rest, above 1 when the car is pushed up (a bump or compression) and below 1 when it goes light. A direction is left off when the log has no speed or GPS to work it out from.
- Use `Lat G`, `Long G` and `Vert G` for what the car is doing. They are the accelerometer channels in g with engine and road vibration filtered out (2 Hz low-pass); the raw `AccelX`/`AccelY`/`AccelZ` channels read much higher than the real g on a rigidly mounted sensor and are best kept for the Spectrum panel.
- Use Math channels to derive signals, such as `hypot(AccelX, AccelY)`. Statistics summarize the visible range; Values reports channels at the cursor.
- To turn a sensor into 0–100%, right-click a time plot where it is at its lowest and choose **Set min** (the menu closes so it is out of the way), right-click where it is at its highest and choose **Set max**, then choose **Generate 0–100%**. This makes a Math channel named after the sensor (for example `TPS1 %`) and adds it to the plot. Min can be the larger number, for a sensor that reads backwards. Readings past the two ends go below 0 or above 100. Generating again for the same channel updates it.
- Spectrum panels show frequency content. Filters can create a cleaner channel, for example `lowpass(AccelZ, 15)`.
- On a G-G (an XY panel of two accelerations), three tiles read the grip envelope: its area, the radius of the circle with the same area, and the most sideways grip, each against the ref lap when laps are overlaid or against a saved G-G picked in **Compare**. Blue means more grip, amber less. The rings are labelled in g and the axis ends say which way is braking, accelerating, left and right.
- Launch and Aero panels use vehicle specifications from the Car tab. Comparisons can overlay saved G-G envelopes and aero grip curves on another log or live session.
- Export a setup to share worksheets, made channels, and analysis settings with teammates.

The channel editor changes display metadata and calibration in the selected device profile. Calibration changes apply to live data immediately and to logs when they are next loaded.

### Setups

A setup is a view: the worksheets and plots, made channels, start/finish line, and the launch, Sim, damper and split settings. Car values are not part of a setup; they belong to the car's device profile, so switching setups never changes the car.

- The name of the setup in use is shown next to the **Setups** button at the top of the window, followed by "saved". There is no Save button: what you change is written into that setup's file about half a second later.
- **Setups** → **New setup** makes a setup and switches to it. It starts from the original view, which is the view the app comes with (premade sheets, default settings and the sample log's start/finish line), unless "What's open now" is picked, which copies the view on screen.
- A setup stays in use when another log is opened, so a new CSV shows the same sheets, channels and settings. Panels that name a channel the new log does not have stay empty.
- **Use** switches to another setup. **Unnamed view** is the view that has no file of its own; it is where the app starts before any setup is made and where an imported setup file lands.
- Each setup is one file in the config folder's `presets` folder. Copy a file to a teammate's `presets` folder to share it. Everything else the app remembers, including which setup is in use and the last log, is in `session.json` in the same config folder, so reinstalling or moving the app does not lose it.
- If the name next to **Setups** turns red, the app could not write to the config folder. It keeps trying; hover over the name for the reason.

## Put the track under the GPS trace

Every track map (the Viewer's map panels, the Live track map and the Sim tab's lap map) has a **Map** menu. Choose **Satellite (USA)** or **Street map** and the app looks up the place the GPS data came from and draws the imagery under the trace. The choice applies to all maps and is remembered; it starts as **Off**.

Imagery is downloaded the first time a place is shown at a given zoom and kept in the config folder, so it is still there with no internet at the track. Look at the venue once while online, at the zoom you want, before you leave. The satellite source is USGS aerial photography and only covers the United States; see [configuration](configuration.md#map-backgrounds) to add another tile server.

## Simulate the car

The **Sim** tab works out what the car described on the Car tab should be able to do and sets that against a log. It has six pages, and the four numbers at the top (75 m acceleration, skidpad lap, lap time, top speed) follow every change.

Start on the **Car** tab. The simulator needs the engine torque curve, gearing, tires, aero and suspension that are entered there. The app comes with values for the G26, and uses each one wherever the selected device has no value of its own. Those are tagged **G26 stock** on the Car tab, on the Sim tab and on the Engine page: they come from the team spec sheet, the 8/8/26 dyno run and the team tire model, a few are assumptions (the driver is taken as 68 kg), and none was measured by the app. Changing a value and pressing **Save** puts yours in the device profile; a stock value you leave alone is not written, so it stays tagged. Values with no stock number are tagged **typical**. To start from a car someone has already entered, **Import car values…** fills the page from the `car:` block of a device file (the `devices/*.yaml` file in their config folder); nothing is saved until you press **Save**. Tires use the Magic Formula: the **Tire model** card starts from typical coefficients built around your peak μ, and you can type coefficients over them or use **Import tire file…** with a `.tir` file or a MATLAB tire model fitted to tire test data. Until you give it a torque curve it uses a stand-in for a restricted 600 cc engine. While that is the case every page of the Sim tab carries a "Not your engine" warning with the stand-in's peak torque and power (58 N·m, 80 hp), so those are not mistaken for dyno numbers, and the Engine page tags its peak tiles and chart as stand-in. If no car values at all have been entered for the selected device, the warning says that too and names the config folder the app is reading, which is the first thing to check when values you expected are missing. Replace the stand-in with **Import dyno file…** (a CSV with RPM and torque or power), by typing points, or from a log as described below.

- **Engine & gearing** draws torque and power, the force at the tires in every gear against the grip limit and drag, and the best shift points. **Estimate from the open log** rebuilds a torque curve from full-throttle pulls in the open log; **Use this as the car's curve** saves it to the profile.
- **Acceleration** runs a standing-start 75 m and overlays the best real launch from the open log.
- **Lap** drives the simulated car around a track: a lap from the open log, the skidpad, the acceleration strip, a track you type or import as straights and corners, or a track outline. See [Tracks and the ideal line](#tracks-and-the-ideal-line). With a logged lap it overlays the real speed trace, colours the lap by what limits the car at each point (braking, cornering, traction, power, shifting), and adds up where the real lap loses time against the simulation. The table at the bottom compares the most g the real car pulled with the most the simulated car did, which tells you whether the tire and aero numbers on the Car tab are right.
- **Skidpad & balance** gives the skidpad time, roll gradient, the front share of lateral load transfer, the understeer gradient and slip angles, and which end of the car runs out of grip first.
- **Dampers** reads a shock dyno table (the AvgCurves sheet saved as CSV: Shock, Setting, TestSpeed_ips, Velocity_ips, Comp_lb, Rebound_lb), plots force against shaft speed for the settings you tick, and works out the percent of critical damping each click setting gives on this car at 25 and 125 mm/s. The forces are measured on the dyno; the damping ratio is calculated from the Car tab's wheel rate, motion ratio and masses. It does not recommend settings.
- **Sweeps** steps one car value across a range and plots the result, for example final drive against 75 m time. **Tire pressure (hot)** is one of the values: it changes cornering grip and stiffness when the imported tire file has pressure coefficients, and has no effect otherwise. Stay inside the pressures the tire was tested at.

**What-if car** changes any value for the comparison without saving it; every page then shows the Car tab's car and the what-if car side by side.

With **Simulated channels in the Viewer** ticked, every timed lap of the open log gets `Sim Speed`, `Sim Long G`, `Sim Lat G`, `Sim Gear`, `Sim RPM` and `Sim Time Gap` channels, so any Viewer plot can lay the simulated car over the real one.

### Tracks and the ideal line

The Lap page's **Track** menu has two ways to bring a track in.

**A track I type in or import (OptimumLap)** is a list of straights and corners, one per line (`straight 60`, `left 9 180deg`, `right 15 20`). **Import track file…** fills the list from:

- an OptimumLap track (`.OLTra`). OptimumLap does not publish this format; the reader was worked out from, and checked against, a real track file, so a file written by a very different OptimumLap version may be refused. If one is, export the track's section table and import that instead.
- a table (CSV, tab or semicolon separated) with one row per section: its type (`Straight`, `Left` or `Right`), length in metres and, for corners, radius in metres.

**A track outline (from a file or found online)** is the middle of the road as a string of points. **Import track file…** also reads these: a table with `x` and `y` columns in metres (`x_m`, `y_m` work too, and `w_tr_right_m` + `w_tr_left_m` or `width` set the track width), a table with latitude and longitude, or a GPX, KML or GeoJSON file. An outline with latitude and longitude can be drawn over the map background.

The same page can look an outline up in OpenStreetMap:

- **Search around the open log** lists the race tracks mapped within 3 km of where the open log was recorded.
- **Search by name** finds a place by name and lists the race tracks there. It is off until the team turns it on; see [Track search](configuration.md#track-search).

A search runs only when you press the button, sends the name or the log's position to public OpenStreetMap servers, and saves the answer in the config folder (`track-search/`) so the same search works offline afterwards. Only roads mapped as race tracks (`highway=raceway`) are found, which covers permanent circuits and kart tracks but not a cone course in a car park. Outlines there are traced by hand from aerial photos, so treat corner radii as approximate, and expect a circuit with several layouts to come back as its main loop plus leftover pieces. Credit OpenStreetMap (© OpenStreetMap contributors) if you publish a result built on one.

Tick **Work out the ideal line** to let the car leave the middle of the track:

- For a typed, imported or outline track, set **Track width** (cone to cone or kerb to kerb; the app does not know it). The car's centre can move half of the width left over after the car itself, which is taken as the wider of the Car tab's two track widths plus 0.2 m of tire.
- For a lap from the open log, set **Room either side of the driven line**. The line then may move that far from the path the GPS recorded, so this shows how much time a different line near the driven one could be worth. It needs GPS.

The app tries six lines that fit in that room, from the one with the least total cornering to shorter ones that cut distance, runs the car down each and keeps the quickest. The **Ideal line** card gives its lap time against the middle of the track (or the driven line), its length and where it sits across the track; the map draws it over the room it had, with **+**, **−** and dragging to look closely. This is a search among smooth lines, a close stand-in for the fastest line and not a proof of it, and the time is theoretical: it carries every assumption of the tire and car model and knows nothing about bumps, cones or the driver.

An outline has its own **Smooth over** setting: the distance the path is averaged over before corner radii are read off it. Leave it at 0 for a drawn or surveyed outline. A path recorded by GPS needs a few metres, because centimetres of position noise turn into large swings in corner radius; a GPX file is taken to be a recorded drive and starts at 3 m.

**Saved tracks.** Type a name next to **Save track** to keep the track on screen: its sections or outline, whether it is a closed loop, its width and its smoothing. It is written as `tracks/<name>.json` in the config folder, so it is still there next time and can be copied to a teammate. Pick it from **Saved tracks** to open it again; **Delete** asks once more before removing the file. Saving also works on a lap from the open log that has GPS: that saves the path the car drove on that lap as an outline, so the same course can be simulated later without the log. It is the line that was driven, not the middle of the track, and it says so when opened. The skidpad and the acceleration strip have nothing to save.

**Simulated laps in the Viewer.** **View this simulated lap in the Viewer** opens the lap as if it were a log, at 100 samples a second, with these channels: Speed (km/h), Long G, Lat G, RPM, Gear, Throttle, Limit (what holds the car back: 0 braking, 1 cornering, 2 traction, 3 power, 4 shifting), Curvature, Latitude, Longitude, X and Y, and Line Offset when the ideal line is on. Each simulated run is its own lap, in this order: the lap as simulated, the driven line from GPS (logged laps with the ideal line on), the ideal line, the what-if car. The Viewer's lap list then shows their times and can overlay them like real laps. The Viewer switches to a sheet called "Simulated lap", made the first time and left alone after that, so it can be rearranged like any other sheet.

Nothing in such a log was measured. The Viewer shows a SIMULATED badge next to its name and every channel carries the theoretical tag, including the distance and lap channels worked out from it; labels and units from the device profile are not applied to it. A track with no real location (typed sections, x/y outlines) is drawn at a made-up position, 1°N 1°E, only so the track map has something to draw. The simulated log is not saved with the logs: open it again from the Sim tab when you need it. While it is open, the Sim tab keeps using the real log that was open before.

With a log open, the page also gives a **likely lap**. It takes the best timed lap in the log, compares it with the simulation of that same lap, and applies the same gap to the track on screen: if the driver was 6% slower than the simulation there, the likely lap is the theoretical time plus 6%. For a logged lap with the ideal line on, it scales the measured lap time by the share the ideal line gains in the simulation instead. The gap between a driver and the simulation changes from track to track (it is mostly braking and traction), so this is a rough guide, and it is only as good as the Car tab.

The simulation treats the car as a point with a speed-dependent grip limit, so it does not model transients, dampers, tire temperature or the driver. Read its numbers as what the car could do, and trust differences between two setups more than absolute times. It is only as good as the Car tab: a lap that does not line up with the real one usually means a value there is off.

## Track maintenance

Open **Maintenance** between **Car** and **Settings**. The sixth tab shortcut opens Maintenance and the seventh opens Settings.

1. Choose **Add vehicle**. Select the device profile for raw logs and check the channel names, speed units and thresholds against the car. Leave automatic assignment off if you want to confirm every run.
2. Open **Usage**, expand a recording and choose **Assign / exclude**. Select the car and enter the local date and time of the first sample. The choice belongs to that revision. With automatic assignment enabled, one vehicle gets past and future logs with an absolute timestamp or a Dawg Viewer UTC backup name. The import date never sets the start time.
3. Under **Components**, add the part and select **Install** with its actual installation time. Give each occupied position a distinct name, such as Front left. Use **Remove / swap** to change parts at one timestamp. A part keeps its lifetime usage when it moves to another vehicle. **Correct dates** recalculates which portions of previous runs count.
4. Choose **Add schedule** on the part. Enter limits in the units shown. The first limit reached makes the task due. For an inspection triggered by telemetry, enter a channel, direction, threshold and duration. You can also set a minimum RPM and cooldown. Choose **View event** to open the recording revision at the trigger in Viewer.
5. After a service or rebuild, choose **Log work** and tick only the schedules completed. This resets their counters from the time entered. Use **Adjust usage** with a reason for an initial balance or correction. **History** lets you void or restore entries and export earlier versions.

Use **Inspections** to make a checklist and record results for the selected vehicle. Failed items stay on the dashboard until you enter a resolution. A checklist result by itself does not reset service counters.

### Reading usage

Only the selected revision of each active library session contributes. The bundled sample and recognized UNO Q simulator backups stay out of totals. Exclude any other test recordings manually. Exact copies count once. If separate files overlap for the same vehicle, both wait for review. Correct their times or exclude the redundant one. Trashing a session removes its usage and restoring it brings its eligible usage back.

Hours and distance use timestamps from the recording. A gap over two seconds or an invalid reading breaks the interval. Engine time starts at the configured RPM and stops below 80% of it. Distance uses the configured speed channel, falling back to the magnitude of `VelNorth` and `VelEast` when available. Unitless GPS velocity is interpreted as m/s. Heat cycles count a cold observation followed by a hot one, including across recordings. Laps require an increasing `Lap` counter or a manual adjustment. Calendar days run from installation or service, including time off the car.

A dash means no measurement. **Partial** means less than 98% of the recorded time has usable samples for that counter. Check assignments and coverage before relying on a schedule. The **Start live estimate** button shows provisional engine time on Live. Only saved, finalized recordings contribute to the library totals.

**CSV** exports component totals and costs. **Export JSON** includes the current maintenance records and usage reports. Back up the library database to preserve the original recordings and complete edit history.

## Test without a logger

Choose **Test mode** in the app to start a simulated car and open a sample outing. Developers can also run `just simulate` from the repository; see the [development guide](development.md).

## Configuration and protocol

Use **Open config folder** to inspect settings and device profiles. See [configuration](configuration.md) for available options and [device protocol](device-protocol.md) for requirements when adding a logger or relay.
