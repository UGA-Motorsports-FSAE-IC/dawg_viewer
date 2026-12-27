package sessionlibrary

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"dawg_viewer/internal/maintenance"
)

// Operator edits are immutable, atomic snapshots. Calculated reports are
// disposable and always refer to a particular recording revision.
func (l *Library) initMaintenance() error {
	_, err := l.db.Exec(`CREATE TABLE IF NOT EXISTS maintenance_revisions (
  version INTEGER PRIMARY KEY, created INTEGER NOT NULL, label TEXT NOT NULL, book TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS maintenance_usage (
  session_id TEXT NOT NULL, revision INTEGER NOT NULL, calc_key TEXT NOT NULL, report TEXT NOT NULL,
  PRIMARY KEY(session_id,revision),
  FOREIGN KEY(session_id,revision) REFERENCES revisions(session_id,number)
 );`)
	return err
}

func (l *Library) Book(ctx context.Context, version int64) (maintenance.Book, error) {
	var b maintenance.Book
	var raw string
	err := l.db.QueryRowContext(ctx, `SELECT book FROM maintenance_revisions WHERE ?=0 OR version=? ORDER BY version DESC LIMIT 1`, version, version).Scan(&raw)
	if version == 0 && errors.Is(err, sql.ErrNoRows) {
		return b, nil
	}
	if err != nil {
		return b, err
	}
	err = json.Unmarshal([]byte(raw), &b)
	return b, err
}

func (l *Library) SaveBook(ctx context.Context, b maintenance.Book, label string) error {
	if err := b.Validate(); err != nil {
		return err
	}
	if strings.TrimSpace(label) == "" {
		return errors.New("describe the maintenance change")
	}
	tx, err := l.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var latest int64
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(version),0) FROM maintenance_revisions").Scan(&latest); err != nil {
		return err
	}
	if latest != b.Version {
		return errors.New("maintenance changed, close this form and refresh before saving")
	}
	check := func(id string, revision int) error {
		var n int
		if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM revisions WHERE session_id=? AND number=?", id, revision).Scan(&n); err != nil {
			return err
		}
		if n != 1 {
			return errors.New("recording revision not found")
		}
		return nil
	}
	for _, c := range b.Choices {
		if err = check(c.Session, c.Revision); err != nil {
			return err
		}
	}
	for _, e := range b.Entries {
		if e.Session != "" {
			if err = check(e.Session, e.Revision); err != nil {
				return err
			}
		}
	}
	b.Version++
	raw, err := json.Marshal(b)
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO maintenance_revisions(version,created,label,book) VALUES (?,?,?,?)", b.Version, time.Now().UnixMilli(), label, string(raw)); err != nil {
		return err
	}
	return tx.Commit()
}

func (l *Library) Changes(ctx context.Context) ([]maintenance.Change, error) {
	rows, err := l.db.QueryContext(ctx, "SELECT version,created,label FROM maintenance_revisions ORDER BY version DESC")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var changes []maintenance.Change
	for rows.Next() {
		var c maintenance.Change
		if err = rows.Scan(&c.Version, &c.At, &c.Label); err != nil {
			return nil, err
		}
		changes = append(changes, c)
	}
	return changes, rows.Err()
}

type UsageRow struct {
	Record maintenance.Record
	Key    string
}

// Usage loads only metadata and summaries. Never hold the library's sole
// connection while decoding or fetching another recording.
func (l *Library) Usage(ctx context.Context) ([]UsageRow, error) {
	rows, err := l.db.QueryContext(ctx, `SELECT s.id,r.number,s.name,r.origin,r.asset_hash,r.source,COALESCE(u.calc_key,''),COALESCE(u.report,'')
 FROM sessions s JOIN revisions r ON s.id=r.session_id AND s.current_revision=r.number
 LEFT JOIN maintenance_usage u ON u.session_id=s.id AND u.revision=r.number
 WHERE s.deleted=0 ORDER BY r.created DESC,s.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var items []UsageRow
	for rows.Next() {
		var row UsageRow
		r := &row.Record
		var raw string
		if err = rows.Scan(&r.ID, &r.Revision, &r.Name, &r.Origin, &r.Asset, &r.Source, &row.Key, &raw); err != nil {
			return nil, err
		}
		if raw != "" && json.Unmarshal([]byte(raw), &r.Report) != nil {
			row.Key = ""
			r.Report = maintenance.Report{}
		}
		items = append(items, row)
	}
	return items, rows.Err()
}

func (l *Library) CacheUsage(ctx context.Context, r maintenance.Record, key string) error {
	raw, err := json.Marshal(r.Report)
	if err != nil {
		return err
	}
	_, err = l.db.ExecContext(ctx, `INSERT INTO maintenance_usage(session_id,revision,calc_key,report) VALUES(?,?,?,?)
 ON CONFLICT(session_id,revision) DO UPDATE SET calc_key=excluded.calc_key,report=excluded.report`, r.ID, r.Revision, key, string(raw))
	return err
}

func (l *Library) ClearUsage(ctx context.Context) error {
	_, err := l.db.ExecContext(ctx, "DELETE FROM maintenance_usage")
	return err
}
