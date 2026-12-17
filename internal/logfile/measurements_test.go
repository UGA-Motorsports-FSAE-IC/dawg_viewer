package logfile

import "testing"

func TestBinaryMeasurementsUseActualSamples(t *testing.T) {
	data := header(map[uint8]string{11: "Old", 12: "Other"})
	data = append(data, firmwareFrame([]LogEntry{
		{TimeStampMS: 100, ID: 12, Value: 1000},
		{TimeStampMS: 350, ID: 11, Value: 30},
		{TimeStampMS: 830, ID: 11, Value: 40},
		{TimeStampMS: 832, ID: 12, Value: 10},
	})...)
	m, err := ReadMeasurements(data, ".BIN", Options{Rename: map[uint8]string{11: "RPM"}, Calibrate: map[string]func(float64) float64{"RPM": func(x float64) float64 { return x * 10 }}}, map[string]bool{"RPM": true})
	if err != nil {
		t.Fatal(err)
	}
	points := m.Channels["RPM"]
	if m.Start != 100 || m.End != 832 || len(m.Channels) != 1 || len(points) != 2 || points[0] != (Point{250, 300}) || points[1] != (Point{730, 400}) {
		t.Fatalf("%+v", m)
	}
}
