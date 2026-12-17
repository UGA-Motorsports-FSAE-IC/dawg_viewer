package services

import (
	"context"
	"encoding/binary"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"dawg_viewer/internal/logfile"
)

func TestFolderReconciliation(t *testing.T) {
	root := t.TempDir()
	s := NewLogService(NewLiveService(root))
	t.Cleanup(func() { _ = s.ServiceShutdown() })
	path := filepath.Join(root, "logs", "run.csv")
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("timestamp_ms,RPM\n0,1000\n10,1100\n"), 0600); err != nil {
		t.Fatal(err)
	}
	old := time.Now().Add(-time.Minute)
	if err := os.Chtimes(path, old, old); err != nil {
		t.Fatal(err)
	}
	bad := filepath.Join(root, "logs", "bad.csv")
	if err := os.WriteFile(bad, []byte("not,a,telemetry,log\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(bad, old, old); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		sessions, err := s.Sessions(false)
		if err != nil || len(sessions) != 1 {
			t.Fatalf("scan %d: %+v %v", i, sessions, err)
		}
	}
	files, err := s.LibraryFiles()
	if err != nil || len(files) != 2 || !strings.HasPrefix(files[1].Status, "error") {
		t.Fatalf("source status: %+v %v", files, err)
	}
	if err := os.WriteFile(path, []byte("timestamp_ms,RPM\n0,2000\n10,2100\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, old.Add(time.Second), old.Add(time.Second)); err != nil {
		t.Fatal(err)
	}
	sessions, err := s.Sessions(false)
	if err != nil || len(sessions) != 1 || sessions[0].Revision != 2 {
		t.Fatalf("changed: %+v %v", sessions, err)
	}
	asset, err := s.library.Path(context.Background(), sessions[0].ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(asset); err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(path); err != nil {
		t.Fatal(err)
	}
	opened, err := s.OpenSession(sessions[0].ID, 0)
	if err != nil || opened.Rows != 2 {
		t.Fatalf("open from database: %+v %v", opened, err)
	}
	if err = s.TrashSession(sessions[0].ID); err != nil {
		t.Fatal(err)
	}
	active, err := s.Sessions(false)
	if err != nil || len(active) != 0 {
		t.Fatalf("trash: %+v %v", active, err)
	}
	if _, _, err = s.library.Read(context.Background(), sessions[0].ID, 1); err == nil {
		t.Fatal("trashed session readable")
	}
}

func TestLoadServesColumnsOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "lap.csv")
	os.WriteFile(path, []byte("timestamp_ms,RPM,TPS1\n1000,4000,10\n1010,4100,12\n1020,4200,15\n"), 0o644)

	s := NewLogService(NewLiveService(t.TempDir()))
	t.Cleanup(func() { _ = s.ServiceShutdown() })
	v, err := s.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if v.Rows != 3 || len(v.Channels) != 2 || v.Channels[0].Name != "RPM" || v.Note != "" {
		t.Fatalf("metadata %+v", v)
	}
	if !strings.HasPrefix(v.Path, "library:") {
		t.Fatalf("recording opened outside library: %q", v.Path)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Load(path); err != nil {
		t.Fatalf("reopen missing source from database: %v", err)
	}

	nextCalled := false
	h := LogDataMiddleware(s)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { nextCalled = true }))

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, v.DataURL, nil))
	body := rec.Body.Bytes()
	if rec.Code != http.StatusOK || len(body) != 3*3*8 {
		t.Fatalf("status %d, %d bytes", rec.Code, len(body))
	}
	f := func(i int) float64 { return math.Float64frombits(binary.LittleEndian.Uint64(body[i*8:])) }
	if f(0) != 0 || f(2) != 0.02 || f(3) != 4000 || f(8) != 15 {
		t.Fatalf("values %v %v %v %v", f(0), f(2), f(3), f(8))
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, v.DataURL, nil))
	if rec.Code != http.StatusNotFound {
		t.Fatalf("second fetch: %d, want 404", rec.Code)
	}

	h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/index.html", nil))
	if !nextCalled {
		t.Fatal("other requests must reach the asset server")
	}
}

func TestLoadReportsUnreadableFiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.csv")
	os.WriteFile(path, []byte("just,some\ntext,here\n"), 0o644)
	s := NewLogService(NewLiveService(t.TempDir()))
	t.Cleanup(func() { _ = s.ServiceShutdown() })
	if _, err := s.Load(path); err == nil {
		t.Fatal("expected an error")
	}
}

func TestLoadUsesSelectedRevisionAndStoredFormat(t *testing.T) {
	s := NewLogService(NewLiveService(t.TempDir()))
	t.Cleanup(func() { _ = s.ServiceShutdown() })
	path := filepath.Join(t.TempDir(), "run.BIN")
	store := func(n int) *ViewerLog {
		t.Helper()
		entries := make([]logfile.LogEntry, n)
		for i := range entries {
			entries[i] = logfile.LogEntry{TimeStampMS: uint32(i * 10), ID: 1, Value: float32(10 + i)}
		}
		if err := os.WriteFile(path, logfile.Encode(map[uint8]string{1: "RPM"}, entries), 0600); err != nil {
			t.Fatal(err)
		}
		v, err := s.Load(path)
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
	first := store(2)
	id := strings.TrimPrefix(first.Path, "library:")
	if err := s.RenameSession(id, "Outing.csv"); err != nil {
		t.Fatal(err)
	}
	check := func(v *ViewerLog, key string, rows int) {
		t.Helper()
		if v.Name != "Outing.csv" || v.Path != key || v.Source != "bin" || v.Rows != rows || v.Note != "resampled to 100 Hz" {
			t.Fatalf("unexpected recording: %+v", v)
		}
	}
	check(store(3), first.Path, 3)
	if err := s.SelectSessionRevision(id, 1); err != nil {
		t.Fatal(err)
	}
	current, err := s.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	check(current, first.Path, 2)
	other, err := s.OpenSession(id, 2)
	if err != nil {
		t.Fatal(err)
	}
	check(other, first.Path+":2", 3)
	summary, err := s.InspectSession(id)
	if err != nil || summary.Rows != 2 || summary.Duration != 0.01 {
		t.Fatalf("summary %+v: %v", summary, err)
	}
	history, err := s.SessionHistory(id)
	if err != nil || len(history) != 2 {
		t.Fatalf("history %+v: %v", history, err)
	}
	if err := s.TrashSession(id); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Load(path); err == nil {
		t.Fatal("opened a removed session")
	}
}
