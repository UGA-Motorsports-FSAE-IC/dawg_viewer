package sessionlibrary

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"
)

func TestMigratesExistingAssetIntoDatabase(t *testing.T) {
	root := filepath.Join(t.TempDir(), "library")
	if err := os.MkdirAll(filepath.Join(root, "assets"), 0700); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(root, "sessions.db"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE assets(hash TEXT PRIMARY KEY,suffix TEXT NOT NULL,size INTEGER NOT NULL);
	CREATE TABLE sessions(id TEXT PRIMARY KEY,name TEXT NOT NULL,current_revision INTEGER NOT NULL,deleted INTEGER NOT NULL DEFAULT 0);
	CREATE TABLE revisions(session_id TEXT NOT NULL,number INTEGER NOT NULL,asset_hash TEXT NOT NULL,source TEXT NOT NULL,origin TEXT NOT NULL,created INTEGER NOT NULL);
	INSERT INTO assets VALUES('old','.csv',4);
	INSERT INTO sessions VALUES('s','old',1,0);
	INSERT INTO revisions VALUES('s',1,'old','local','old.csv',0);`)
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	asset := filepath.Join(root, "assets", "old.csv")
	if err = os.WriteFile(asset, []byte("data"), 0600); err != nil {
		t.Fatal(err)
	}
	l, err := Open(root)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(asset); err != nil {
		t.Fatal(err)
	}
	data, _, err := l.Read(context.Background(), "s", 1)
	if err != nil || string(data) != "data" {
		t.Fatalf("migrated %q: %v", data, err)
	}
	if err = l.Close(); err != nil {
		t.Fatal(err)
	}
}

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
	if err = os.Remove(p); err != nil {
		t.Fatal(err)
	}
	data, suffix, err := l.Read(ctx, s.ID, 1)
	if err != nil || suffix != ".csv" || string(data) != "timestamp_ms,RPM\n0,1000\n" {
		t.Fatalf("database copy %q %q: %v", data, suffix, err)
	}
}
