package services

import (
	"path/filepath"
	"strings"
	"testing"

	"dawg_viewer/internal/config"
)

// Measure through publication of a one-time URL, before the webview fetches it.
func BenchmarkSampleLog(b *testing.B) {
	b.Run("FirstRun", func(b *testing.B) {
		for b.Loop() {
			b.StopTimer()
			root := b.TempDir()
			b.StartTimer()
			live := NewLiveService(root)
			if err := live.loadLocked(); err != nil {
				b.Fatal(err)
			}
			s := NewLogService(live)
			if _, err := s.Load(live.Stock().SampleLog); err != nil {
				b.Fatal(err)
			}
			b.StopTimer()
			if err := s.ServiceShutdown(); err != nil {
				b.Fatal(err)
			}
			b.StartTimer()
		}
	})

	root := b.TempDir()
	s := NewLogService(NewLiveService(root))
	b.Cleanup(func() { _ = s.ServiceShutdown() })
	if _, err := config.Locate(root); err != nil {
		b.Fatal(err)
	}
	path := filepath.Join(root, "logs", config.SampleLogName)
	v, err := s.Load(path)
	if err != nil {
		b.Fatal(err)
	}
	id := strings.TrimPrefix(v.Path, "library:")
	for name, open := range map[string]func() (*ViewerLog, error){
		"Tracked": func() (*ViewerLog, error) { return s.Load(path) },
		"Library": func() (*ViewerLog, error) { return s.OpenSession(id, 0) },
	} {
		b.Run(name, func(b *testing.B) {
			for b.Loop() {
				s.data.Clear()
				got, err := open()
				if err != nil || got.Rows != v.Rows {
					b.Fatalf("reopening sample: %v, %v", got, err)
				}
			}
		})
	}
}
