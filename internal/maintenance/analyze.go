package maintenance

import (
	"context"
	"errors"
	"math"
	"slices"
	"sort"
	"strings"

	"dawg_viewer/internal/logfile"
)

const maxGap = 2000 // milliseconds

// Analyze splits usage at installation and service boundaries. Times in the
// report are relative so the operator can correct a clock without moving data.
func Analyze(ctx context.Context, data []byte, suffix string, opts logfile.Options, v Vehicle, rules []Rule, start int64, cuts []int64) (Report, error) {
	wanted := map[string]bool{v.RPM: true, v.Speed: true, v.Throttle: true, v.Coolant: true, v.Gear: true, v.Brake: true, "Lap": true, "VelNorth": true, "VelEast": true}
	for _, r := range rules {
		wanted[r.Channel] = true
	}
	delete(wanted, "")
	for _, c := range opts.Combine {
		if wanted[c.Name] {
			wanted[c.Hi] = true
			wanted[c.Lo] = true
		}
	}
	m, err := logfile.ReadMeasurements(data, suffix, opts, wanted)
	if err != nil {
		return Report{}, err
	}
	if !(m.End > m.Start) || m.End-m.Start > 365*86400000 {
		return Report{}, errors.New("check recording duration")
	}
	if err := ctx.Err(); err != nil {
		return Report{}, err
	}
	ch := m.Channels
	for _, c := range opts.Combine {
		if !wanted[c.Name] || len(ch[c.Name]) != 0 {
			continue
		}
		for _, p := range ch[c.Hi] {
			ch[c.Name] = append(ch[c.Name], logfile.Point{T: p.T, V: p.V + at(ch[c.Lo], p.T)})
		}
	}
	report := Report{Duration: int64(math.Ceil(m.End - m.Start)), Note: m.Note}
	if m.Unzoned {
		report.Note += " Recording time has no time zone. Confirm the local start."
	} else if m.Start >= 946684800000 && m.Start < 4102444800000 {
		report.Epoch = int64(math.Round(m.Start))
		if start == 0 {
			start = report.Epoch
		}
	}
	edges := []int64{0}
	if start != 0 {
		for _, cut := range cuts {
			if cut > start && cut < start+report.Duration {
				edges = append(edges, cut-start)
			}
		}
	}
	slices.Sort(edges)
	edges = slices.Compact(edges)
	for _, t := range edges {
		report.Segments = append(report.Segments, Segment{Offset: t, Values: map[string]float64{}, Coverage: map[string]float64{}})
	}
	event := func(t float64, kind, rule string, value float64) {
		report.Events = append(report.Events, Event{Offset: int64(t), Kind: kind, Rule: rule, Value: value})
	}
	// Count only intervals bounded by valid observations. Never carry the last
	// sample forward through a gap or assume a missing channel measured zero.
	type endPoint struct {
		T, V, Mean float64
		counts     map[string]float64
	}
	walk := func(name string, valid func(float64) bool, fn func(*Segment, logfile.Point, endPoint, bool)) {
		points := ch[name]
		idx := 0
		fresh := true
		for i := 1; i < len(points); i++ {
			a, b := points[i-1], points[i]
			if !finite(a.V) || !finite(b.V) || !valid(a.V) || !valid(b.V) || b.T-a.T > maxGap {
				fresh = true
				continue
			}
			for t := a.T; t < b.T; {
				for idx+1 < len(edges) && float64(edges[idx+1]) <= t {
					idx++
				}
				end := b.T
				if idx+1 < len(edges) {
					end = min(end, float64(edges[idx+1]))
				}
				// State channels are stepped at observations. Integrate continuous
				// channels linearly across each subinterval.
				s := &report.Segments[idx]
				mean := a.V + (b.V-a.V)*((t-a.T)+(end-a.T))/(2*(b.T-a.T))
				next := a.V
				if end == b.T {
					next = b.V
				}
				// A discrete change at a cut belongs to the incoming part.
				counts := s.Values
				if idx+1 < len(edges) && end == float64(edges[idx+1]) {
					counts = report.Segments[idx+1].Values
				}
				fn(s, logfile.Point{T: t, V: a.V}, endPoint{end, next, mean, counts}, fresh)
				fresh = false
				t = end
			}
		}
	}
	positive := func(x float64) bool { return x >= 0 }
	anyValue := func(float64) bool { return true }
	// Match the Viewer's GPS speed fallback when no direct speed is present.
	if v.Speed != "" && len(ch[v.Speed]) == 0 && len(ch["VelNorth"]) > 0 && len(ch["VelEast"]) > 0 {
		for _, p := range ch["VelNorth"] {
			east := at(ch["VelEast"], p.T)
			ch[v.Speed] = append(ch[v.Speed], logfile.Point{T: p.T, V: math.Hypot(p.V, east)})
		}
		m.Units[v.Speed] = m.Units["VelNorth"]
		if m.Units[v.Speed] == "" {
			m.Units[v.Speed] = "m/s"
		}
		report.Note += " Speed derived from VelNorth and VelEast (" + m.Units[v.Speed] + ")."
	}
	speed := ch[v.Speed]
	unit := strings.ToLower(strings.TrimSpace(m.Units[v.Speed]))
	if unit == "" {
		unit = v.Unit
	}
	factor := map[string]float64{"km/h": 1, "kph": 1, "kmh": 1, "mph": 1.609344, "m/s": 3.6}[unit]
	if factor == 0 && len(speed) > 0 {
		report.Note += " Unsupported speed unit: " + unit
	}
	running := false
	walk(v.RPM, positive, func(s *Segment, a logfile.Point, b endPoint, fresh bool) {
		dt := b.T - a.T
		if fresh {
			running = a.V >= v.Running
		}
		for _, k := range []string{"hours", "revs", "high", "starts"} {
			s.Coverage[k] += dt
		}
		if running {
			s.Values["hours"] += dt / 3600000
		}
		if a.V >= v.High {
			s.Values["high"] += dt / 3600000
		}
		s.Values["revs"] += b.Mean * dt / 60000
		if vel := at(speed, a.T); finite(vel) && vel >= 0 && factor > 0 {
			s.Coverage["idle"] += dt
			if running && vel*factor < 1 {
				s.Values["idle"] += dt / 3600000
			}
		}
		if !running && b.V >= v.Running {
			b.counts["starts"]++
			running = true
		}
		if b.V < v.Running*0.8 {
			running = false
		}
	})
	if factor > 0 {
		walk(v.Speed, positive, func(s *Segment, a logfile.Point, b endPoint, _ bool) {
			dt := b.T - a.T
			s.Coverage["km"] += dt
			s.Coverage["moving"] += dt
			s.Values["km"] += b.Mean * factor * dt / 3600000
			if a.V*factor >= 1 {
				s.Values["moving"] += dt / 3600000
			}
		})
	}
	walk(v.Throttle, anyValue, func(s *Segment, a logfile.Point, b endPoint, _ bool) {
		s.Coverage["full"] += b.T - a.T
		if a.V >= v.Full {
			s.Values["full"] += (b.T - a.T) / 3600000
		}
	})
	walk(v.Gear, anyValue, func(s *Segment, a logfile.Point, b endPoint, _ bool) {
		s.Coverage["shifts"] += b.T - a.T
		if math.Round(a.V) != math.Round(b.V) {
			b.counts["shifts"]++
		}
	})
	walk("Lap", positive, func(s *Segment, a logfile.Point, b endPoint, _ bool) {
		s.Coverage["laps"] += b.T - a.T
		if math.Floor(b.V) == math.Floor(a.V)+1 {
			b.counts["laps"]++
		}
	})
	walk(v.Brake, positive, func(s *Segment, a logfile.Point, b endPoint, _ bool) {
		s.Coverage["brakes"] += b.T - a.T
		if a.V < v.Pressure && b.V >= v.Pressure {
			b.counts["brakes"]++
		}
	})
	// Keep transitions so a cold observation in one file can arm a hot cycle in the next.
	state := ""
	temperature := func(p logfile.Point) {
		next := ""
		if p.V <= v.Cold {
			next = "cold"
		} else if p.V >= v.Hot {
			next = "hot"
		}
		if next != "" && next != state {
			event(p.T, next, "", p.V)
			state = next
		}
	}
	walk(v.Coolant, anyValue, func(s *Segment, a logfile.Point, b endPoint, _ bool) {
		s.Coverage["heat"] += b.T - a.T
		temperature(a)
		temperature(logfile.Point{T: b.T, V: b.V})
	})
	for _, r := range rules {
		if err := ctx.Err(); err != nil {
			return Report{}, err
		}
		if r.Channel == "" || r.Disabled {
			continue
		}
		since, last := -1.0, math.Inf(-1)
		triggered := false
		walk(r.Channel, anyValue, func(s *Segment, a logfile.Point, b endPoint, fresh bool) {
			rpm := at(ch[v.RPM], a.T)
			valid := r.MinRPM == 0 || finite(rpm) && rpm >= 0
			if valid {
				s.Coverage[r.ID] += b.T - a.T
			}
			if fresh {
				since = -1
				triggered = false
			}
			if !valid || r.MinRPM > 0 && rpm < r.MinRPM || !(r.Below && a.V < r.Threshold || !r.Below && a.V > r.Threshold) {
				since = -1
				triggered = false
				return
			}
			if since < 0 {
				since = a.T
			}
			fire := since + r.Duration*1000
			if !triggered && b.T >= fire && fire-last >= r.Cooldown*1000 {
				event(fire, "condition", r.ID, a.V)
				triggered = true
				last = fire
			}
		})
	}
	return report, nil
}

func finite(x float64) bool { return !math.IsNaN(x) && !math.IsInf(x, 0) }
func at(points []logfile.Point, t float64) float64 {
	i := sort.Search(len(points), func(i int) bool { return points[i].T > t })
	if i == 0 || t-points[i-1].T > maxGap {
		return math.NaN()
	}
	return points[i-1].V
}
