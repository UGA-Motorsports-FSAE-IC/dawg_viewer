package sessionlibrary

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestImportReplaceAndRestore(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	l, err := Open(filepath.Join(root, "library"))
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	first := filepath.Join(root, "first.csv")
	second := filepath.Join(root, "second.csv")
	if err = os.WriteFile(first, []byte("timestamp_ms,RPM\n0,1000\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(second, []byte("timestamp_ms,RPM\n0,2000\n"), 0600); err != nil {
		t.Fatal(err)
	}
	s, err := l.Import(ctx, first, "local", first)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = l.Replace(ctx, s.ID, second, "local", second); err != nil {
		t.Fatal(err)
	}
	h, err := l.History(ctx, s.ID)
	if err != nil || len(h) != 2 || h[0].Number != 2 {
		t.Fatalf("history %+v: %v", h, err)
	}
	if err = l.SelectRevision(ctx, s.ID, 1); err != nil {
		t.Fatal(err)
	}
	if newer, err := l.Replace(ctx, s.ID, second, "local", second); err != nil || newer.Revision != 3 {
		t.Fatalf("replace after rollback: %+v, %v", newer, err)
	}
	if err = l.SelectRevision(ctx, s.ID, 1); err != nil {
		t.Fatal(err)
	}
	p, err := l.Path(ctx, s.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(p)
	if err != nil || string(b) != "timestamp_ms,RPM\n0,1000\n" {
		t.Fatalf("selected asset %s: %v", b, err)
	}
	if err = l.Trash(ctx, s.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = l.Path(ctx, s.ID, 0); err == nil {
		t.Fatal("trashed session opened")
	}
	if err = l.Restore(ctx, s.ID); err != nil {
		t.Fatal(err)
	}
	if _, err = l.Path(ctx, s.ID, 0); err != nil {
		t.Fatal(err)
	}
}
