package logfile

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func BenchmarkLoad(b *testing.B) {
	// Five minutes of 50 Hz telemetry across 60 channels.
	log := &Log{Names: map[uint8]string{}}
	for id := range uint8(60) {
		log.Names[id] = fmt.Sprintf("Signal%d", id)
	}
	for i := range 15000 {
		for id := range uint8(60) {
			log.Entries = append(log.Entries, LogEntry{uint32(i * 20), id, float32(i+int(id)) / 10})
		}
	}
	table, err := Normalize(log, Options{Hz: 50})
	if err != nil {
		b.Fatal(err)
	}
	var long, wide bytes.Buffer
	if err := WriteCSV(&long, log); err != nil {
		b.Fatal(err)
	}
	if err := WriteTableCSV(&wide, table); err != nil {
		b.Fatal(err)
	}
	for name, data := range map[string][]byte{
		"raw.bin":  Encode(log.Names, log.Entries),
		"long.csv": long.Bytes(),
		"wide.csv": wide.Bytes(),
	} {
		path := filepath.Join(b.TempDir(), name)
		if err := os.WriteFile(path, data, 0600); err != nil {
			b.Fatal(err)
		}
		b.Run(name, func(b *testing.B) {
			b.SetBytes(int64(len(data)))
			for b.Loop() {
				got, _, err := Load(path, Options{Hz: 50})
				if err != nil || len(got.TimeMS) != 15000 || len(got.Columns) != 60 {
					b.Fatalf("loading %s: %v", name, err)
				}
			}
		})
	}
}
