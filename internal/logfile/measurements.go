package logfile

import (
	"bytes"
	"cmp"
	"errors"
	"math"
	"slices"
	"strings"
)

// Measurements retains actual sample times for counters. Neither the Viewer's
// resampling grid nor forward-filled gaps are suitable for this calculation.
type Measurements struct {
	Start, End float64
	Channels   map[string][]Point
	Units      map[string]string
	Note       string
	Unzoned    bool
}
type Point struct{ T, V float64 } // milliseconds from first sample, calibrated value

func ReadMeasurements(data []byte, suffix string, opts Options, wanted map[string]bool) (Measurements, error) {
	m := Measurements{Start: math.Inf(1), End: math.Inf(-1), Channels: map[string][]Point{}, Units: map[string]string{}}
	r := bytes.NewReader(data)
	var log *Log
	var err error
	if strings.EqualFold(suffix, ".bin") {
		log, err = Decode(r)
		if err == nil {
			applyRename(log, opts.Rename)
		}
	} else {
		header, blocks, decimal, e := csvInput(r, data)
		if e != nil {
			return m, e
		}
		if !isLong(header) {
			t, e := loadWide(blocks, header, decimal, false)
			if e != nil {
				return m, e
			}
			m.Start, m.End, m.Note = t.TimeMS[0], t.TimeMS[len(t.TimeMS)-1], t.Note
			m.Unzoned = t.unzoned
			for j, name := range t.Columns {
				if !wanted[name] {
					continue
				}
				points := make([]Point, 0, len(t.TimeMS))
				for i, ts := range t.TimeMS {
					points = append(points, Point{ts - m.Start, t.Values[j][i]})
				}
				m.Channels[name] = uniquePoints(points)
				m.Units[name] = t.Units[j]
			}
			return m, nil
		}
		log, err = readLong(blocks)
	}
	if err != nil {
		return m, err
	}
	names := columnNames(log)
	var last float64
	for _, e := range log.Entries {
		t := float64(e.TimeStampMS)
		if last-t > 2000 {
			return m, errors.New("recording clock moves backwards, check for a reset")
		}
		last = t
		m.Start = min(t, m.Start)
		m.End = max(t, m.End)
		name := names[e.ID]
		if !wanted[name] {
			continue
		}
		v := float64(e.Value)
		if conv := opts.Calibrate[log.Names[e.ID]]; conv != nil {
			v = conv(v)
		}
		m.Channels[name] = append(m.Channels[name], Point{t, v})
	}
	for name, points := range m.Channels {
		for i := range points {
			points[i].T -= m.Start
		}
		slices.SortStableFunc(points, func(a, b Point) int { return cmp.Compare(a.T, b.T) })
		m.Channels[name] = uniquePoints(points)
	}
	return m, nil
}

func uniquePoints(points []Point) []Point {
	out := points[:0]
	for _, p := range points {
		if len(out) > 0 && out[len(out)-1].T == p.T {
			out[len(out)-1] = p
		} else {
			out = append(out, p)
		}
	}
	return out
}
