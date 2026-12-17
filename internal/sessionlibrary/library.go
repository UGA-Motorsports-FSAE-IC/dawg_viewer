package sessionlibrary

import (
	"bytes"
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

type SourceFile struct {
	Path      string `json:"path"`
	SessionID string `json:"sessionId"`
	Size      int64  `json:"size"`
	Status    string `json:"status"`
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
	if _, err = db.Exec(`CREATE TABLE IF NOT EXISTS source_files (path TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), size INTEGER NOT NULL, modified INTEGER NOT NULL, asset_hash TEXT NOT NULL)`); err != nil {
		db.Close()
		return nil, err
	}
	if _, err = db.Exec(`CREATE TABLE IF NOT EXISTS source_errors (path TEXT PRIMARY KEY, message TEXT NOT NULL)`); err != nil {
		db.Close()
		return nil, err
	}
	var hasData bool
	columns, err := db.Query(`PRAGMA table_info(assets)`)
	if err != nil {
		db.Close()
		return nil, err
	}
	for columns.Next() {
		var index int
		var name, kind string
		var required, primary int
		var defaultValue any
		if err = columns.Scan(&index, &name, &kind, &required, &defaultValue, &primary); err != nil {
			break
		}
		if name == "data" {
			hasData = true
		}
	}
	columns.Close()
	if err != nil {
		db.Close()
		return nil, err
	}
	if !hasData {
		if _, err = db.Exec(`ALTER TABLE assets ADD COLUMN data BLOB`); err != nil {
			db.Close()
			return nil, err
		}
	}
	if err = l.migrateAssets(); err != nil {
		db.Close()
		return nil, err
	}
	if err = l.initMaintenance(); err != nil {
		db.Close()
		return nil, err
	}
	return l, nil
}

func (l *Library) migrateAssets() error {
	rows, err := l.db.Query(`SELECT hash,suffix FROM assets WHERE data IS NULL`)
	if err != nil {
		return err
	}
	type asset struct{ hash, suffix string }
	var missing []asset
	for rows.Next() {
		var a asset
		if err = rows.Scan(&a.hash, &a.suffix); err != nil {
			break
		}
		missing = append(missing, a)
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return err
	}
	for _, a := range missing {
		data, e := os.ReadFile(filepath.Join(l.dir, "assets", a.hash+a.suffix))
		if e != nil {
			return fmt.Errorf("migrating %s: %w", a.hash, e)
		}
		if _, e = l.db.Exec(`UPDATE assets SET data=? WHERE hash=?`, data, a.hash); e != nil {
			return e
		}
	}
	return nil
}

func (l *Library) Close() error { return l.db.Close() }

func (l *Library) Import(ctx context.Context, path, source, origin string) (Session, error) {
	return l.Replace(ctx, "", path, source, origin)
}

// Replace creates a revision after the input has been safely copied into managed storage.
func (l *Library) Replace(ctx context.Context, id, path, source, origin string) (Session, error) {
	if err := ctx.Err(); err != nil {
		return Session{}, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return Session{}, err
	}
	return l.ReplaceBytes(ctx, id, path, source, origin, data)
}

// ReplaceBytes stores the same snapshot that the caller validated.
func (l *Library) ReplaceBytes(ctx context.Context, id, path, source, origin string, data []byte) (Session, error) {
	suffix := strings.ToLower(filepath.Ext(path))
	if suffix != ".bin" && suffix != ".csv" && suffix != ".tsv" && suffix != ".txt" {
		return Session{}, fmt.Errorf("unsupported log type %q", suffix)
	}
	// Include the parser extension in the storage key. Identical bytes with
	// different supported extensions can require different loading paths.
	h := sha256.New()
	h.Write(data)
	h.Write([]byte(suffix))
	hash := hex.EncodeToString(h.Sum(nil))
	dst := filepath.Join(l.dir, "assets", hash+suffix)
	if _, err := os.Stat(dst); errors.Is(err, os.ErrNotExist) {
		tmp, err := os.CreateTemp(filepath.Dir(dst), ".import-*")
		if err != nil {
			return Session{}, err
		}
		defer os.Remove(tmp.Name())
		if _, err = io.Copy(tmp, &contextReader{ctx, bytes.NewReader(data)}); err != nil {
			tmp.Close()
			return Session{}, err
		}
		if err = tmp.Close(); err != nil {
			return Session{}, err
		}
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
	if _, err = tx.ExecContext(ctx, "INSERT OR IGNORE INTO assets(hash,suffix,size,data) VALUES(?,?,?,?)", hash, suffix, len(data), data); err != nil {
		return Session{}, err
	}
	var revision int
	if err = tx.QueryRowContext(ctx, "SELECT name FROM sessions WHERE id=? AND deleted=0", id).Scan(&name); errors.Is(err, sql.ErrNoRows) {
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

// Session returns the selected revision's metadata without listing the whole library.
func (l *Library) Session(ctx context.Context, id string) (Session, error) {
	var s Session
	err := l.db.QueryRowContext(ctx, "SELECT s.id,s.name,s.current_revision,r.source,r.created FROM sessions s JOIN revisions r ON r.session_id=s.id AND r.number=s.current_revision WHERE s.id=? AND s.deleted=0", id).Scan(&s.ID, &s.Name, &s.Revision, &s.Source, &s.Imported)
	return s, err
}

// Read returns the original recording bytes held in SQLite.
func (l *Library) Read(ctx context.Context, id string, revision int) ([]byte, string, error) {
	recording, err := l.ReadRecording(ctx, id, revision)
	return recording.Data, recording.Suffix, err
}

type Recording struct {
	Data   []byte
	Suffix string
	Name   string
}

// ReadRecording resolves the name and selected asset in a single query.
func (l *Library) ReadRecording(ctx context.Context, id string, revision int) (Recording, error) {
	var r Recording
	err := l.db.QueryRowContext(ctx, "SELECT a.data,a.suffix,s.name FROM revisions r JOIN assets a ON a.hash=r.asset_hash JOIN sessions s ON s.id=r.session_id WHERE s.id=? AND r.number=CASE WHEN ?=0 THEN s.current_revision ELSE ? END AND s.deleted=0", id, revision, revision).Scan(&r.Data, &r.Suffix, &r.Name)
	return r, err
}

// Tracked reports whether a physical file still matches the version imported.
func (l *Library) Tracked(ctx context.Context, path string, size, modified int64) (bool, error) {
	var oldSize, oldModified int64
	err := l.db.QueryRowContext(ctx, `SELECT size,modified FROM source_files WHERE path=?`, path).Scan(&oldSize, &oldModified)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return size == oldSize && modified == oldModified, nil
}

func (l *Library) Track(ctx context.Context, path string, size, modified int64, session Session) error {
	var hash string
	if err := l.db.QueryRowContext(ctx, `SELECT asset_hash FROM revisions WHERE session_id=? AND number=?`, session.ID, session.Revision).Scan(&hash); err != nil {
		return err
	}
	_, err := l.db.ExecContext(ctx, `INSERT INTO source_files(path,session_id,size,modified,asset_hash) VALUES(?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET session_id=excluded.session_id,size=excluded.size,modified=excluded.modified,asset_hash=excluded.asset_hash`, path, session.ID, size, modified, hash)
	return err
}

func (l *Library) SourceSession(ctx context.Context, path string) (string, error) {
	var id string
	err := l.db.QueryRowContext(ctx, `SELECT session_id FROM source_files WHERE path=?`, path).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return id, err
}

func (l *Library) IsDeleted(ctx context.Context, id string) (bool, error) {
	var deleted bool
	err := l.db.QueryRowContext(ctx, `SELECT deleted FROM sessions WHERE id=?`, id).Scan(&deleted)
	return deleted, err
}

func (l *Library) Files(ctx context.Context) ([]SourceFile, error) {
	rows, err := l.db.QueryContext(ctx, `SELECT path,session_id,size,modified FROM source_files ORDER BY path`)
	if err != nil {
		return nil, err
	}
	out := []SourceFile{}
	for rows.Next() {
		var f SourceFile
		var modified int64
		if err = rows.Scan(&f.Path, &f.SessionID, &f.Size, &modified); err != nil {
			return nil, err
		}
		info, e := os.Stat(f.Path)
		switch {
		case errors.Is(e, os.ErrNotExist):
			f.Status = "missing"
		case e != nil:
			f.Status = "error"
		case info.Size() != f.Size || info.ModTime().UnixNano() != modified:
			f.Status = "changed"
		default:
			f.Status = "imported"
		}
		out = append(out, f)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	problems, err := l.db.QueryContext(ctx, `SELECT path,message FROM source_errors ORDER BY path`)
	if err != nil {
		return nil, err
	}
	defer problems.Close()
	for problems.Next() {
		var path, message string
		if err = problems.Scan(&path, &message); err != nil {
			return nil, err
		}
		out = append(out, SourceFile{Path: path, Status: "error: " + message})
	}
	return out, problems.Err()
}

func (l *Library) SourceError(ctx context.Context, path string, problem error) error {
	_, err := l.db.ExecContext(ctx, `INSERT INTO source_errors(path,message) VALUES(?,?) ON CONFLICT(path) DO UPDATE SET message=excluded.message`, path, problem.Error())
	return err
}
func (l *Library) ClearSourceError(ctx context.Context, path string) error {
	_, err := l.db.ExecContext(ctx, `DELETE FROM source_errors WHERE path=?`, path)
	return err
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
