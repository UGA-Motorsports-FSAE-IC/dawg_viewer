package services

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"log"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"dawg_viewer/internal/config"
	"dawg_viewer/internal/logfile"
	"dawg_viewer/internal/maintenance"
)

func (s *LogService) Maintenance() (maintenance.Snapshot, error) {
	return s.maintenanceSnapshot(context.Background(), false)
}

func (s *LogService) SaveMaintenance(b maintenance.Book, label string) error {
	l, err := s.sessionLibrary()
	if err != nil {
		return err
	}
	if err = l.SaveBook(context.Background(), b, label); err == nil {
		s.wakeMaintenance()
	}
	return err
}

func (s *LogService) RecalculateMaintenance() error {
	l, err := s.sessionLibrary()
	if err != nil {
		return err
	}
	if err = l.ClearUsage(context.Background()); err == nil {
		s.wakeMaintenance()
	}
	return err
}

func (s *LogService) MaintenanceHistory() ([]maintenance.Change, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return nil, err
	}
	return l.Changes(context.Background())
}

func (s *LogService) MaintenanceVersion(version int64) (maintenance.Book, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return maintenance.Book{}, err
	}
	return l.Book(context.Background(), version)
}

func (s *LogService) wakeMaintenance() {
	select {
	case s.maintenanceWake <- struct{}{}:
	default:
	}
}

func (s *LogService) maintenanceWorker(ctx context.Context) {
	defer s.scanWG.Done()
	for {
		select {
		case <-ctx.Done():
			return
		case <-s.maintenanceWake:
			if _, err := s.maintenanceSnapshot(ctx, true); err != nil && ctx.Err() == nil {
				log.Printf("maintenance: %v", err)
			}
		}
	}
}

type usageConfig struct {
	vehicle maintenance.Vehicle
	rules   []maintenance.Rule
	cuts    []int64
	opts    logfile.Options
	key     string
	problem string
}

func usageKey(values ...any) string {
	raw, _ := json.Marshal(values)
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

func newUsageConfig(b maintenance.Book, v maintenance.Vehicle, profiles []config.Profile) usageConfig {
	c := usageConfig{vehicle: v}
	var cal string
	if v.Profile != "" {
		c.problem = "The selected calibration profile is unavailable"
		for _, p := range profiles {
			if p.ID == v.Profile {
				c.opts = (deviceTarget{profile: p}).options()
				cal = usageKey(p.Rename, p.Calibrations, p.Combine)
				c.problem = ""
				break
			}
		}
	}
	parts := map[string]bool{}
	for _, f := range b.Fits {
		if f.Vehicle == v.ID {
			parts[f.Part] = true
			c.cuts = append(c.cuts, f.Start, f.End)
		}
	}
	for _, e := range b.Entries {
		if !e.Void && parts[e.Part] && len(e.Rules) > 0 {
			c.cuts = append(c.cuts, e.At)
		}
	}
	slices.Sort(c.cuts)
	c.cuts = slices.Compact(c.cuts)
	for _, r := range b.Rules {
		if r.Channel != "" && !r.Disabled && parts[r.Part] {
			c.rules = append(c.rules, r)
		}
	}
	// Bump when the interpretation of a sample changes.
	c.key = usageKey(2, v, c.rules, cal)
	return c
}

func (c usageConfig) cacheKey(r maintenance.Record) string {
	var offsets []int64
	for _, cut := range c.cuts {
		if cut > r.Start && cut < r.Start+r.Report.Duration {
			offsets = append(offsets, cut-r.Start)
		}
	}
	return usageKey(c.key, r.Asset, offsets)
}

// Import time describes a file operation, never when the vehicle ran. Only
// Dawg's UTC backup names and absolute log clocks qualify for auto-assignment.
func assignRecording(r *maintenance.Record, choice maintenance.Choice, auto string) {
	r.Vehicle = ""
	r.Clock = "Unconfirmed"
	r.Start = 0
	name := filepath.Base(r.Origin)
	if r.Report.Epoch > 0 {
		r.Start = r.Report.Epoch
		r.Clock = "Log clock"
		r.Vehicle = auto
	} else if len(name) >= 19 {
		if t, err := time.Parse("2006-01-02_15-04-05", name[:19]); err == nil {
			r.Start = t.UnixMilli()
			r.Clock = "Filename estimate"
			if strings.HasPrefix(name[19:], "_live_") {
				r.Clock = "Live backup · UTC"
				r.Vehicle = auto
			}
		}
	}
	if choice.Session != "" && !choice.Exclude {
		r.Vehicle = choice.Vehicle
		r.Start = choice.Start
		r.Clock = "Confirmed"
	}
}

// Only the worker reads blobs. A snapshot requested by the UI can always
// return immediately with pending rows while the next calculation runs.
func (s *LogService) maintenanceSnapshot(ctx context.Context, compute bool) (maintenance.Snapshot, error) {
	var out maintenance.Snapshot
	l, err := s.sessionLibrary()
	if err != nil {
		return out, err
	}
	out.Book, err = l.Book(ctx, 0)
	if err != nil || len(out.Book.Vehicles) == 0 {
		return out, err
	}
	rows, err := l.Usage(ctx)
	if err != nil {
		return out, err
	}
	s.live.mu.Lock()
	profiles := slices.Clone(s.live.profiles)
	s.live.mu.Unlock()
	recording := s.live.Status().Recording
	configs := map[string]usageConfig{}
	auto := ""
	for _, v := range out.Book.Vehicles {
		if v.Auto {
			auto = v.ID
		}
		configs[v.ID] = newUsageConfig(out.Book, v, profiles)
	}
	fallback := out.Book.Vehicles[0].ID
	if auto != "" {
		fallback = auto
	}
	choices := map[string]maintenance.Choice{}
	for _, c := range out.Book.Choices {
		choices[fmt.Sprintf("%s:%d", c.Session, c.Revision)] = c
	}
	for _, row := range rows {
		if err := ctx.Err(); err != nil {
			return out, err
		}
		r := row.Record
		choice := choices[fmt.Sprintf("%s:%d", r.ID, r.Revision)]
		assignRecording(&r, choice, auto)
		// Match the shipped sample even after a rename or copy.
		r.Sample = r.Asset == "3c630db6c209ada2473c7c935110f36e01f68c654d87050912ae7bc7ed0d6912" || strings.EqualFold(filepath.Base(r.Origin), config.SampleLogName)
		if strings.Contains(strings.ToLower(filepath.Base(r.Origin)), "_live_uno-q-sim") {
			r.Sample = true
			r.Clock = "Simulator backup"
		}
		r.Excluded = r.Sample || choice.Exclude
		active := recording != "" && strings.EqualFold(filepath.Base(recording), filepath.Base(r.Origin))
		cfg, ok := configs[r.Vehicle]
		if !ok {
			cfg = configs[fallback]
		}
		switch {
		case active:
			r.Excluded = true
			r.Clock = "Recording in progress"
			r.Report = maintenance.Report{}
		case r.Excluded:
			r.Report = maintenance.Report{}
		case row.Key != cfg.cacheKey(r):
			if !compute {
				r.Pending = true
				r.Report = maintenance.Report{}
				s.wakeMaintenance()
				break
			}
			r.Report = maintenance.Report{Problem: cfg.problem}
			if cfg.problem == "" {
				rec, readErr := l.ReadRecording(ctx, r.ID, r.Revision)
				if readErr != nil {
					return out, readErr
				}
				start := r.Start
				if r.Clock == "Filename estimate" {
					start = 0
				}
				report, e := maintenance.Analyze(ctx, rec.Data, rec.Suffix, cfg.opts, cfg.vehicle, cfg.rules, start, cfg.cuts)
				if e != nil {
					report.Problem = e.Error()
				}
				r.Report = report
			}
			assignRecording(&r, choice, auto)
			if err = l.CacheUsage(ctx, r, cfg.cacheKey(r)); err != nil {
				return out, err
			}
		}
		if !compute {
			out.Records = append(out.Records, r)
		}
	}
	return out, nil
}
