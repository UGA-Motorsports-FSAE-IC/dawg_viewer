package maintenance

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
)

// Book is the operator-authored portion of the tracker. Calculated usage is
// disposable and versioned separately from these records.
type Book struct {
	Version   int64      `json:"version"`
	Vehicles  []Vehicle  `json:"vehicles"`
	Parts     []Part     `json:"parts"`
	Fits      []Fit      `json:"fits"`
	Rules     []Rule     `json:"rules"`
	Entries   []Entry    `json:"entries"`
	Choices   []Choice   `json:"choices"`
	Templates []Template `json:"templates"`
	Checks    []Check    `json:"checks"`
}

type Vehicle struct {
	ID       string  `json:"id"`
	Name     string  `json:"name"`
	Profile  string  `json:"profile"`
	Auto     bool    `json:"auto"`
	RPM      string  `json:"rpm"`
	Speed    string  `json:"speed"`
	Unit     string  `json:"unit"`
	Running  float64 `json:"running"`
	High     float64 `json:"high"`
	Coolant  string  `json:"coolant"`
	Cold     float64 `json:"cold"`
	Hot      float64 `json:"hot"`
	Throttle string  `json:"throttle"`
	Full     float64 `json:"full"`
	Brake    string  `json:"brake"`
	Pressure float64 `json:"pressure"`
	Gear     string  `json:"gear"`
}

type Part struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	Category     string  `json:"category"`
	Serial       string  `json:"serial"`
	Manufacturer string  `json:"manufacturer"`
	Number       string  `json:"number"`
	Owner        string  `json:"owner"`
	State        string  `json:"state"`
	Purchased    string  `json:"purchased"`
	Cost         float64 `json:"cost"`
	Notes        string  `json:"notes"`
}

type Fit struct {
	ID       string `json:"id"`
	Part     string `json:"part"`
	Vehicle  string `json:"vehicle"`
	Position string `json:"position"`
	Start    int64  `json:"start"`
	End      int64  `json:"end"`
}

type Rule struct {
	ID        string             `json:"id"`
	Part      string             `json:"part"`
	Name      string             `json:"name"`
	Limits    map[string]float64 `json:"limits"`
	Warning   float64            `json:"warning"`
	Disabled  bool               `json:"disabled"`
	Channel   string             `json:"channel"`
	Below     bool               `json:"below"`
	Threshold float64            `json:"threshold"`
	Duration  float64            `json:"duration"`
	Cooldown  float64            `json:"cooldown"`
	MinRPM    float64            `json:"minRPM"`
	Severity  string             `json:"severity"`
	Template  string             `json:"template"`
}

type Entry struct {
	ID        string   `json:"id"`
	Part      string   `json:"part"`
	Vehicle   string   `json:"vehicle"`
	At        int64    `json:"at"`
	Title     string   `json:"title"`
	Kind      string   `json:"kind"`
	Rules     []string `json:"rules"`
	Person    string   `json:"person"`
	Cost      float64  `json:"cost"`
	Materials string   `json:"materials"`
	Notes     string   `json:"notes"`
	Metric    string   `json:"metric"`
	Amount    float64  `json:"amount"`
	Session   string   `json:"session"`
	Revision  int      `json:"revision"`
	Void      bool     `json:"void"`
}

type Choice struct {
	Session  string `json:"session"`
	Revision int    `json:"revision"`
	Vehicle  string `json:"vehicle"`
	Start    int64  `json:"start"`
	Exclude  bool   `json:"exclude"`
}

type Template struct {
	ID    string   `json:"id"`
	Name  string   `json:"name"`
	Items []string `json:"items"`
}

type Check struct {
	ID         string   `json:"id"`
	Vehicle    string   `json:"vehicle"`
	At         int64    `json:"at"`
	Name       string   `json:"name"`
	Person     string   `json:"person"`
	Results    []Result `json:"results"`
	Resolution string   `json:"resolution"`
}
type Result struct {
	Item   string `json:"item"`
	Status string `json:"status"`
	Notes  string `json:"notes"`
}

type Snapshot struct {
	Book    Book     `json:"book"`
	Records []Record `json:"records"`
}

type Record struct {
	ID       string `json:"id"`
	Revision int    `json:"revision"`
	Name     string `json:"name"`
	Origin   string `json:"origin"`
	Asset    string `json:"asset"`
	Source   string `json:"source"`
	Vehicle  string `json:"vehicle"`
	Start    int64  `json:"start"`
	Clock    string `json:"clock"`
	Excluded bool   `json:"excluded"`
	Sample   bool   `json:"sample"`
	Pending  bool   `json:"pending"`
	Report   Report `json:"report"`
}

type Report struct {
	Epoch    int64     `json:"epoch"`
	Duration int64     `json:"duration"`
	Note     string    `json:"note"`
	Problem  string    `json:"problem"`
	Segments []Segment `json:"segments"`
	Events   []Event   `json:"events"`
}

type Segment struct {
	Offset   int64              `json:"offset"`
	Values   map[string]float64 `json:"values"`
	Coverage map[string]float64 `json:"coverage"`
}

type Event struct {
	Offset int64   `json:"offset"`
	Kind   string  `json:"kind"`
	Rule   string  `json:"rule"`
	Value  float64 `json:"value"`
}

type Change struct {
	Version int64  `json:"version"`
	At      int64  `json:"at"`
	Label   string `json:"label"`
}

var metrics = []string{"hours", "km", "moving", "idle", "revs", "starts", "heat", "high", "full", "shifts", "brakes", "sessions", "days", "testing", "laps"}

func (b Book) Validate() error {
	ids := map[string]bool{}
	register := func(id string) bool {
		if strings.TrimSpace(id) == "" || ids[id] {
			return false
		}
		ids[id] = true
		return true
	}
	positive := func(v float64) bool { return v > 0 && !math.IsInf(v, 0) }
	vehicles := map[string]bool{}
	auto := false
	for _, v := range b.Vehicles {
		if !register(v.ID) || strings.TrimSpace(v.Name) == "" || !positive(v.Running) || v.High < v.Running || v.Hot <= v.Cold || !slices.Contains([]string{"mph", "km/h", "m/s"}, v.Unit) || strings.TrimSpace(v.RPM) == "" {
			return errors.New("check vehicle name, channels, speed unit and thresholds")
		}
		if v.Auto && auto {
			return errors.New("choose only one vehicle for automatic assignment")
		}
		auto = auto || v.Auto
		vehicles[v.ID] = true
	}
	parts := map[string]bool{}
	for _, p := range b.Parts {
		if !register(p.ID) || strings.TrimSpace(p.Name) == "" || p.Cost < 0 || !slices.Contains([]string{"Spare", "Awaiting inspection", "Awaiting repair", "Retired", "Failed"}, p.State) {
			return errors.New("invalid component or cost")
		}
		parts[p.ID] = true
	}
	for i, f := range b.Fits {
		if !register(f.ID) || !parts[f.Part] || !vehicles[f.Vehicle] || f.Start <= 0 || f.End != 0 && f.End <= f.Start {
			return errors.New("check the installation dates and component")
		}
		for _, prev := range b.Fits[:i] {
			if (prev.End != 0 && prev.End <= f.Start) || (f.End != 0 && f.End <= prev.Start) {
				continue
			}
			if f.Part == prev.Part {
				return errors.New("this component was already installed during that period")
			}
			if f.Vehicle == prev.Vehicle && strings.TrimSpace(f.Position) != "" && strings.EqualFold(strings.TrimSpace(f.Position), strings.TrimSpace(prev.Position)) {
				return fmt.Errorf("position %s is occupied during that period", f.Position)
			}
		}
	}
	templates := map[string]bool{}
	for _, t := range b.Templates {
		if !register(t.ID) || strings.TrimSpace(t.Name) == "" || len(t.Items) == 0 {
			return errors.New("give the checklist a name and at least one item")
		}
		templates[t.ID] = true
	}
	rules := map[string]string{}
	for _, r := range b.Rules {
		if !register(r.ID) || !parts[r.Part] || strings.TrimSpace(r.Name) == "" || r.Warning <= 0 || r.Warning > 100 || r.Duration < 0 || r.Cooldown < 0 || r.MinRPM < 0 || r.Template != "" && !templates[r.Template] {
			return errors.New("invalid schedule or warning level")
		}
		if len(r.Limits) == 0 && strings.TrimSpace(r.Channel) == "" {
			return errors.New("set a service interval or a condition")
		}
		for k, n := range r.Limits {
			if !slices.Contains(metrics, k) || !positive(n) {
				return errors.New("service intervals must be positive")
			}
		}
		rules[r.ID] = r.Part
	}
	for _, e := range b.Entries {
		if !register(e.ID) || !parts[e.Part] || e.At <= 0 || strings.TrimSpace(e.Title) == "" || e.Cost < 0 || e.Vehicle != "" && !vehicles[e.Vehicle] {
			return errors.New("invalid history entry")
		}
		if e.Kind == "Adjustment" && (!slices.Contains(metrics, e.Metric) || e.Metric == "days" || e.Amount == 0 || strings.TrimSpace(e.Notes) == "") {
			return errors.New("enter a nonzero adjustment and a reason")
		}
		for _, id := range e.Rules {
			if rules[id] != e.Part || e.Kind != "Service" && e.Kind != "Rebuild" {
				return errors.New("only completed work can reset a matching schedule")
			}
		}
	}
	seen := map[string]bool{}
	for _, c := range b.Choices {
		key := fmt.Sprintf("%s:%d", c.Session, c.Revision)
		if c.Session == "" || c.Revision <= 0 || seen[key] || !c.Exclude && (!vehicles[c.Vehicle] || c.Start <= 0) {
			return errors.New("choose the vehicle and confirm the recording time")
		}
		seen[key] = true
	}
	for _, c := range b.Checks {
		if !register(c.ID) || !vehicles[c.Vehicle] || c.At <= 0 || strings.TrimSpace(c.Name) == "" || len(c.Results) == 0 {
			return errors.New("incomplete inspection")
		}
		for _, r := range c.Results {
			if strings.TrimSpace(r.Item) == "" || !slices.Contains([]string{"Pass", "Fail", "N/A"}, r.Status) {
				return errors.New("complete every inspection item")
			}
		}
	}
	return nil
}
