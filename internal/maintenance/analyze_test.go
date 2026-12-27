package maintenance

import (
	"context"
	"math"
	"testing"
	"time"

	"dawg_viewer/internal/logfile"
)

func testVehicle() Vehicle {
	return Vehicle{ID: "car", Name: "Car", RPM: "RPM", Speed: "VSS", Unit: "mph", Running: 500, High: 3000, Coolant: "CLT1", Cold: 40, Hot: 80, Gear: "Gear", Throttle: "TPS1", Full: 95, Brake: "FBPS", Pressure: 5}
}

func near(t *testing.T, got, want float64) {
	t.Helper()
	if math.Abs(got-want) > 1e-9 || math.IsNaN(got) {
		t.Fatalf("got %v want %v", got, want)
	}
}

func TestSplitUsage(t *testing.T) {
	const csv = `time,RPM,VSS,CLT1,Gear,TPS1,FBPS,OilPres,Lap
s,rpm,km/h,C,,%,bar,bar,
2026-01-01T00:00:00Z,1000,0,30,1,96,0,2,0
2026-01-01T00:00:01Z,3000,36,85,2,96,10,2,1
2026-01-01T00:00:02Z,4000,36,90,2,50,15,2,1
2026-01-01T00:00:09Z,4000,36,90,2,50,15,2,1
`
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC).UnixMilli()
	r, err := Analyze(context.Background(), []byte(csv), ".csv", logfile.Options{}, testVehicle(), []Rule{{ID: "oil", Channel: "OilPres", Below: true, Threshold: 5, Duration: 1.5, MinRPM: 500}}, 0, []int64{start + 500, start + 500, start + 50000})
	if err != nil {
		t.Fatal(err)
	}
	if r.Epoch != start || r.Duration != 9000 || len(r.Segments) != 2 {
		t.Fatalf("%+v", r)
	}
	a, b := r.Segments[0], r.Segments[1]
	near(t, a.Values["km"], 9*0.5/3600)
	near(t, b.Values["km"], (27*0.5+36)/3600)
	near(t, a.Values["revs"], 1500*0.5/60)
	near(t, b.Values["revs"], (2500*0.5+3500)/60)
	near(t, b.Coverage["hours"], 1500)
	near(t, b.Values["hours"], 1.5/3600)
	near(t, b.Values["high"], 1.0/3600)
	for _, k := range []string{"brakes", "shifts", "laps"} {
		near(t, a.Values[k], 0)
		near(t, b.Values[k], 1)
	}
	if len(r.Events) != 3 || r.Events[0].Kind != "cold" || r.Events[1].Offset != 1000 || r.Events[2].Rule != "oil" || r.Events[2].Offset != 1500 {
		t.Fatalf("%+v", r.Events)
	}
}

func TestCountersAtInstallation(t *testing.T) {
	const data = "time,RPM,Gear\n0,0,0\n1,1000,1\n2,1000,1\n"
	r, err := Analyze(context.Background(), []byte(data), ".csv", logfile.Options{}, testVehicle(), nil, 10000, []int64{11000})
	if err != nil {
		t.Fatal(err)
	}
	for _, k := range []string{"starts", "shifts"} {
		near(t, r.Segments[0].Values[k], 0)
		near(t, r.Segments[1].Values[k], 1)
	}
}

func TestRawGapsAndCalibration(t *testing.T) {
	const data = `timestamp_ms,id,signal,value
0,1,RPM,0
200,1,RPM,120
200,1,RPM,400
1000,1,RPM,220
1300,1,RPM,0
4000,1,RPM,500
5100,1,RPM,500
`
	r, err := Analyze(context.Background(), []byte(data), ".csv", logfile.Options{Calibrate: map[string]func(float64) float64{"RPM": func(x float64) float64 { return x * 2 }}}, testVehicle(), nil, 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	s := r.Segments[0]
	near(t, s.Coverage["hours"], 2400)
	near(t, s.Values["hours"], 2.2/3600)
	near(t, s.Values["starts"], 1)
	if _, ok := s.Coverage["km"]; ok {
		t.Fatal("unknown speed recorded")
	}
}

func TestBadClocksAndMissingObservations(t *testing.T) {
	for _, data := range []string{"time,RPM\n1,1\n1,1\n", "time,RPM\n0,50\n8,60\n1,0\n", "timestamp_ms,id,signal,value\n5000,1,RPM,20\n0,1,RPM,1000\n"} {
		if _, err := Analyze(context.Background(), []byte(data), ".csv", logfile.Options{}, testVehicle(), nil, 0, nil); err == nil {
			t.Errorf("accepted %q", data)
		}
	}
	data := "time,RPM,VSS\n0,1000,10\n1,,10\n2,1000,10\n"
	r, err := Analyze(context.Background(), []byte(data), ".csv", logfile.Options{}, testVehicle(), nil, 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	near(t, r.Segments[0].Coverage["hours"], 0)
	near(t, r.Segments[0].Values["km"], 20*1.609344/3600)
}

func TestUnzonedClockAndGPSSpeed(t *testing.T) {
	const data = `time,VelNorth,VelEast
2026-01-01 10:00:00,3,4
2026-01-01 10:00:01,3,4
`
	r, err := Analyze(context.Background(), []byte(data), ".csv", logfile.Options{}, testVehicle(), nil, 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	if r.Epoch != 0 || r.Note == "" {
		t.Fatal("unconfirmed date was trusted")
	}
	near(t, r.Segments[0].Values["km"], .005)
}

func TestInstallationConstraints(t *testing.T) {
	b := Book{Vehicles: []Vehicle{testVehicle()}, Parts: []Part{{ID: "p", Name: "Hub", State: "Spare"}, {ID: "q", Name: "Replacement", State: "Spare"}}, Fits: []Fit{{ID: "a", Part: "p", Vehicle: "car", Position: "FL", Start: 1, End: 50}, {ID: "b", Part: "q", Vehicle: "car", Position: "fl", Start: 50}}}
	if err := b.Validate(); err != nil {
		t.Fatal(err)
	}
	b.Fits[1].Start = 40
	if b.Validate() == nil {
		t.Fatal("overlapping positions")
	}
	b.Fits[1].Position = "RR"
	b.Fits[1].Part = "p"
	if b.Validate() == nil {
		t.Fatal("same part installed twice")
	}
	b.Fits = b.Fits[:1]
	b.Entries = []Entry{{ID: "adjust", Part: "p", Title: "Initial", At: 1, Kind: "Adjustment", Metric: "hours", Amount: 5}}
	if b.Validate() == nil {
		t.Fatal("missing reason")
	}
}
