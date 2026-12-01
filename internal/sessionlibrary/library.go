package sessionlibrary

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

type Session struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Revision int    `json:"revision"`
	Source   string `json:"source"`
	Imported int64  `json:"imported"`
	Deleted  bool   `json:"deleted"`
}

type Revision struct {
	Number  int    `json:"number"`
	Asset   string `json:"asset"`
	Source  string `json:"source"`
	Origin  string `json:"origin"`
	Created int64  `json:"created"`
}

type Library struct {
	db  *sql.DB
	dir string
}

func Open(dir string) (*Library, error) {
	if err := os.MkdirAll(filepath.Join(dir, "assets"), 0o700); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", filepath.Join(dir, "sessions.db"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	l := &Library{db: db, dir: dir}
	_, err = db.Exec(`PRAGMA foreign_keys=ON;
		CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, name TEXT NOT NULL, current_revision INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
		CREATE TABLE IF NOT EXISTS assets (hash TEXT PRIMARY KEY, suffix TEXT NOT NULL, size INTEGER NOT NULL);
		CREATE TABLE IF NOT EXISTS revisions (session_id TEXT NOT NULL REFERENCES sessions(id), number INTEGER NOT NULL, asset_hash TEXT NOT NULL REFERENCES assets(hash), source TEXT NOT NULL, origin TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(session_id, number));
		CREATE INDEX IF NOT EXISTS revisions_asset ON revisions(asset_hash);`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return l, nil
}

func (l *Library) Close() error { return l.db.Close() }

func (l *Library) Import(ctx context.Context, path, source, origin string) (Session, error) {
	return l.Replace(ctx, "", path, source, origin)
}

// Replace creates a revision after the input has been safely copied into managed storage.
func (l *Library) Replace(ctx context.Context, id, path, source, origin string) (Session, error) {
	f, err := os.Open(path)
	if err != nil {
		return Session{}, err
	}
	defer f.Close()
	suffix := strings.ToLower(filepath.Ext(path))
	if suffix != ".bin" && suffix != ".csv" && suffix != ".tsv" && suffix != ".txt" {
		return Session{}, fmt.Errorf("unsupported log type %q", suffix)
	}
	tmp, err := os.CreateTemp(filepath.Join(l.dir, "assets"), ".import-*")
	if err != nil {
		return Session{}, err
	}
	defer os.Remove(tmp.Name())
	h := sha256.New()
	size, err := io.Copy(io.MultiWriter(tmp, h), &contextReader{ctx, f})
	if err != nil {
		tmp.Close()
		return Session{}, err
	}
	if err = tmp.Close(); err != nil {
		return Session{}, err
	}
	// Include the parser extension in the storage key. Identical bytes with
	// different supported extensions can require different loading paths.
	h.Write([]byte(suffix))
	hash := hex.EncodeToString(h.Sum(nil))
	dst := filepath.Join(l.dir, "assets", hash+suffix)
	if _, err = os.Stat(dst); errors.Is(err, os.ErrNotExist) {
		if err = os.Rename(tmp.Name(), dst); err != nil {
			return Session{}, err
		}
	} else if err != nil {
		return Session{}, err
	}
	if source == "" {
		source = "local"
	}
	if origin == "" {
		origin = path
	}
	if id == "" {
		id = fmt.Sprintf("%x", time.Now().UnixNano())
	}
	name := filepath.Base(path)
	now := time.Now().UnixMilli()
	tx, err := l.db.BeginTx(ctx, nil)
	if err != nil {
		return Session{}, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "INSERT OR IGNORE INTO assets(hash,suffix,size) VALUES(?,?,?)", hash, suffix, size); err != nil {
		return Session{}, err
	}
	var revision int
	if err = tx.QueryRowContext(ctx, "SELECT current_revision FROM sessions WHERE id=? AND deleted=0", id).Scan(&revision); errors.Is(err, sql.ErrNoRows) {
		if _, err = tx.ExecContext(ctx, "INSERT INTO sessions(id,name,current_revision) VALUES(?,?,0)", id, name); err != nil {
			return Session{}, err
		}
	} else if err != nil {
		return Session{}, err
	}
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(number),0) FROM revisions WHERE session_id=?", id).Scan(&revision); err != nil {
		return Session{}, err
	}
	revision++
	if _, err = tx.ExecContext(ctx, "INSERT INTO revisions(session_id,number,asset_hash,source,origin,created) VALUES(?,?,?,?,?,?)", id, revision, hash, source, origin, now); err != nil {
		return Session{}, err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE sessions SET current_revision=? WHERE id=?", revision, id); err != nil {
		return Session{}, err
	}
	if err = tx.Commit(); err != nil {
		return Session{}, err
	}
	return Session{ID: id, Name: name, Revision: revision, Source: source, Imported: now}, nil
}

func (l *Library) List(ctx context.Context, deleted bool) ([]Session, error) {
	rows, err := l.db.QueryContext(ctx, `SELECT s.id,s.name,s.current_revision,r.source,r.created,s.deleted FROM sessions s JOIN revisions r ON r.session_id=s.id AND r.number=s.current_revision WHERE s.deleted=? ORDER BY r.created DESC`, deleted)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Session{}
	for rows.Next() {
		var s Session
		if err = rows.Scan(&s.ID, &s.Name, &s.Revision, &s.Source, &s.Imported, &s.Deleted); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

func (l *Library) History(ctx context.Context, id string) ([]Revision, error) {
	rows, err := l.db.QueryContext(ctx, `SELECT r.number,r.asset_hash,r.source,r.origin,r.created FROM revisions r WHERE r.session_id=? ORDER BY r.number DESC`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Revision{}
	for rows.Next() {
		var r Revision
		if err = rows.Scan(&r.Number, &r.Asset, &r.Source, &r.Origin, &r.Created); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (l *Library) Path(ctx context.Context, id string, revision int) (string, error) {
	var hash, suffix string
	err := l.db.QueryRowContext(ctx, `SELECT a.hash,a.suffix FROM revisions r JOIN assets a ON a.hash=r.asset_hash JOIN sessions s ON s.id=r.session_id WHERE s.id=? AND r.number=CASE WHEN ?=0 THEN s.current_revision ELSE ? END AND s.deleted=0`, id, revision, revision).Scan(&hash, &suffix)
	if err != nil {
		return "", err
	}
	return filepath.Join(l.dir, "assets", hash+suffix), nil
}

func (l *Library) Rename(ctx context.Context, id, name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("session name cannot be empty")
	}
	return l.change(ctx, "UPDATE sessions SET name=? WHERE id=?", name, id)
}
func (l *Library) Trash(ctx context.Context, id string) error {
	return l.change(ctx, "UPDATE sessions SET deleted=1 WHERE id=?", id)
}
func (l *Library) Restore(ctx context.Context, id string) error {
	return l.change(ctx, "UPDATE sessions SET deleted=0 WHERE id=?", id)
}
func (l *Library) SelectRevision(ctx context.Context, id string, revision int) error {
	return l.change(ctx, "UPDATE sessions SET current_revision=? WHERE id=? AND EXISTS(SELECT 1 FROM revisions WHERE session_id=? AND number=?)", revision, id, id, revision)
}
func (l *Library) change(ctx context.Context, q string, args ...any) error {
	r, err := l.db.ExecContext(ctx, q, args...)
	if err != nil {
		return err
	}
	n, err := r.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return sql.ErrNoRows
	}
	return nil
}

type contextReader struct {
	ctx    context.Context
	reader io.Reader
}

func (r *contextReader) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.reader.Read(p)
}
