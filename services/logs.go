package services

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"dawg_viewer/internal/config"
	"dawg_viewer/internal/fileserver"
	"dawg_viewer/internal/logdata"
	"dawg_viewer/internal/logfile"
	"dawg_viewer/internal/sessionlibrary"
)

const EventLogProgress = "logs:progress"

func init() {
	application.RegisterEvent[LogProgress](EventLogProgress)
}

type RemoteLog struct {
	Name       string `json:"name"`
	Number     int    `json:"number"`
	Date       string `json:"date"`
	Downloaded bool   `json:"downloaded"`
}

type LocalLog struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	Kind     string `json:"kind"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified"`
}

type LogProgress struct {
	File    string `json:"file"`
	Index   int    `json:"index"`
	Count   int    `json:"count"`
	Stage   string `json:"stage"`
	Done    int64  `json:"done"`
	Total   int64  `json:"total"`
	Message string `json:"message"`
}

type ViewerChannel struct {
	Name string `json:"name"`
	Unit string `json:"unit"`
}

type ViewerLog struct {
	Name     string          `json:"name"`
	Source   string          `json:"source"`
	Path     string          `json:"path"`
	Rows     int             `json:"rows"`
	Note     string          `json:"note"`
	DataURL  string          `json:"dataUrl"`
	Channels []ViewerChannel `json:"channels"`
}

func (t deviceTarget) options() logfile.Options {
	convs, _ := t.profile.Converters()
	cal := map[string]func(float64) float64{}
	for name, c := range convs {
		cal[name] = c
	}
	var combine []logfile.Combine
	for _, c := range t.profile.Combine {
		combine = append(combine, logfile.Combine{Name: c.Name, Hi: c.Hi, Lo: c.Lo})
	}
	return logfile.Options{Hz: t.csvHz, Rename: t.profile.RenameByID(), Calibrate: cal, Combine: combine}
}

type LogService struct {
	live        *LiveService
	library     *sessionlibrary.Library
	libraryErr  error
	libraryOnce sync.Once

	mu         sync.Mutex
	serverOn   *deviceTarget
	data       logdata.Store
	scanMu     sync.Mutex
	scanCancel context.CancelFunc
	scanWG     sync.WaitGroup
}

func NewLogService(live *LiveService) *LogService {
	return &LogService{live: live}
}

func (s *LogService) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	scanCtx, cancel := context.WithCancel(ctx)
	s.scanCancel = cancel
	s.scanWG.Add(1)
	go func() {
		defer s.scanWG.Done()
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			if err := s.SyncLogsFolder(); err != nil {
				log.Printf("session library scan: %v", err)
			}
			select {
			case <-scanCtx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
	return nil
}

func (s *LogService) ServiceShutdown() error {
	if s.scanCancel != nil {
		s.scanCancel()
	}
	s.scanWG.Wait()
	s.data.Clear()
	if s.library != nil {
		_ = s.library.Close()
	}
	return s.FinishRemote()
}

func (s *LogService) sessionLibrary() (*sessionlibrary.Library, error) {
	s.libraryOnce.Do(func() {
		dir, err := config.Locate(s.live.override)
		if err != nil {
			s.libraryErr = err
			return
		}
		s.library, s.libraryErr = sessionlibrary.Open(filepath.Join(dir.Path, "library"))
	})
	if s.libraryErr != nil {
		return nil, s.libraryErr
	}
	return s.library, nil
}

func (s *LogService) Sessions(deleted bool) ([]sessionlibrary.Session, error) {
	if !deleted {
		if err := s.SyncLogsFolder(); err != nil {
			return nil, err
		}
	}
	l, err := s.sessionLibrary()
	if err != nil {
		return nil, err
	}
	return l.List(context.Background(), deleted)
}

// SyncLogsFolder imports finalized CSVs and records their physical source.
func (s *LogService) SyncLogsFolder() error {
	s.scanMu.Lock()
	defer s.scanMu.Unlock()
	l, err := s.sessionLibrary()
	if err != nil {
		return err
	}
	dir, err := config.Locate(s.live.override)
	if err != nil {
		return err
	}
	settings, err := config.LoadSettings(dir.Path)
	if err != nil {
		return err
	}
	folder := config.ResolvePath(dir.Path, settings.LogsDir)
	entries, err := os.ReadDir(folder)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.EqualFold(filepath.Ext(entry.Name()), ".csv") {
			continue
		}
		path := filepath.Join(folder, entry.Name())
		info, e := entry.Info()
		if e != nil {
			return e
		}
		if time.Since(info.ModTime()) < 2*time.Second {
			continue
		}
		ctx := context.Background()
		tracked, e := l.Tracked(ctx, path, info.Size(), info.ModTime().UnixNano())
		if e != nil {
			return e
		}
		if tracked {
			continue
		}
		id, e := l.SourceSession(ctx, path)
		if e != nil {
			return e
		}
		if id != "" {
			deleted, e := l.IsDeleted(ctx, id)
			if e != nil {
				return e
			}
			if deleted {
				continue
			}
		}
		if _, _, e = logfile.Load(path, logfile.Options{}); e != nil {
			if err = l.SourceError(ctx, path, e); err != nil {
				return err
			}
			continue
		}
		end, e := os.Stat(path)
		if e != nil {
			return e
		}
		if end.Size() != info.Size() || !end.ModTime().Equal(info.ModTime()) {
			continue
		}
		var session sessionlibrary.Session
		if id == "" {
			session, e = l.Import(ctx, path, "folder", path)
		} else {
			session, e = l.Replace(ctx, id, path, "folder", path)
		}
		if e != nil {
			return e
		}
		if e = l.Track(ctx, path, end.Size(), end.ModTime().UnixNano(), session); e != nil {
			return e
		}
		if e = l.ClearSourceError(ctx, path); e != nil {
			return e
		}
	}
	return nil
}

func (s *LogService) SessionHistory(id string) ([]sessionlibrary.Revision, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return nil, err
	}
	return l.History(context.Background(), id)
}

func (s *LogService) LibraryFiles() ([]sessionlibrary.SourceFile, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return nil, err
	}
	return l.Files(context.Background())
}

func (s *LogService) ImportSession(path string) (sessionlibrary.Session, error) {
	return s.importSession(path, "local", path)
}

func (s *LogService) importSession(path, source, origin string) (sessionlibrary.Session, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	if _, _, err = logfile.Load(path, logfile.Options{}); err != nil {
		return sessionlibrary.Session{}, err
	}
	return s.recordSource(l, path, source, origin)
}

func (s *LogService) recordSource(l *sessionlibrary.Library, path, source, origin string) (sessionlibrary.Session, error) {
	s.scanMu.Lock()
	defer s.scanMu.Unlock()
	ctx := context.Background()
	before, err := os.Stat(path)
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	tracked, err := l.Tracked(ctx, abs, before.Size(), before.ModTime().UnixNano())
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	id, err := l.SourceSession(ctx, abs)
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	if tracked {
		items, err := l.List(ctx, false)
		if err != nil {
			return sessionlibrary.Session{}, err
		}
		for _, item := range items {
			if item.ID == id {
				return item, nil
			}
		}
	}
	if id != "" {
		deleted, err := l.IsDeleted(ctx, id)
		if err != nil {
			return sessionlibrary.Session{}, err
		}
		if deleted {
			return sessionlibrary.Session{}, fmt.Errorf("source %s belongs to a removed session", path)
		}
	}
	after, err := os.Stat(path)
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	if before.Size() != after.Size() || !before.ModTime().Equal(after.ModTime()) {
		return sessionlibrary.Session{}, fmt.Errorf("%s changed during import", path)
	}
	var session sessionlibrary.Session
	if id == "" {
		session, err = l.Import(ctx, path, source, origin)
	} else {
		session, err = l.Replace(ctx, id, path, source, origin)
	}
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	if err = l.Track(ctx, abs, after.Size(), after.ModTime().UnixNano(), session); err != nil {
		return sessionlibrary.Session{}, err
	}
	if err = l.ClearSourceError(ctx, abs); err != nil {
		return sessionlibrary.Session{}, err
	}
	return session, nil
}

func (s *LogService) ReplaceSession(id, path string) (sessionlibrary.Session, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	if _, _, err = logfile.Load(path, logfile.Options{}); err != nil {
		return sessionlibrary.Session{}, err
	}
	return l.Replace(context.Background(), id, path, "local", path)
}

func (s *LogService) OpenSession(id string, revision int) (*ViewerLog, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return nil, err
	}
	path, cleanup, err := storedFile(l, id, revision)
	if err != nil {
		return nil, err
	}
	defer cleanup()
	v, err := s.loadFile(path)
	if err != nil {
		return nil, err
	}
	items, err := l.List(context.Background(), false)
	if err != nil {
		return nil, err
	}
	for _, item := range items {
		if item.ID == id {
			v.Name = item.Name
			break
		}
	}
	v.Path = fmt.Sprintf("library:%s", id)
	if revision != 0 {
		v.Path = fmt.Sprintf("library:%s:%d", id, revision)
	}
	return v, nil
}

func storedFile(l *sessionlibrary.Library, id string, revision int) (string, func(), error) {
	data, suffix, err := l.Read(context.Background(), id, revision)
	if err != nil {
		return "", nil, err
	}
	f, err := os.CreateTemp("", "dawg-session-*"+suffix)
	if err != nil {
		return "", nil, err
	}
	cleanup := func() { _ = os.Remove(f.Name()) }
	if _, err = f.Write(data); err != nil {
		f.Close()
		cleanup()
		return "", nil, err
	}
	if err = f.Close(); err != nil {
		cleanup()
		return "", nil, err
	}
	return f.Name(), cleanup, nil
}

func (s *LogService) RenameSession(id, name string) error {
	l, err := s.sessionLibrary()
	if err != nil {
		return err
	}
	return l.Rename(context.Background(), id, name)
}
func (s *LogService) TrashSession(id string) error {
	l, err := s.sessionLibrary()
	if err != nil {
		return err
	}
	return l.Trash(context.Background(), id)
}
func (s *LogService) RestoreSession(id string) error {
	l, err := s.sessionLibrary()
	if err != nil {
		return err
	}
	return l.Restore(context.Background(), id)
}
func (s *LogService) SelectSessionRevision(id string, revision int) error {
	l, err := s.sessionLibrary()
	if err != nil {
		return err
	}
	return l.SelectRevision(context.Background(), id, revision)
}

type SessionSummary struct {
	ID       string   `json:"id"`
	Rows     int      `json:"rows"`
	Duration float64  `json:"duration"`
	Channels []string `json:"channels"`
}

type SessionComparison struct {
	Left           SessionSummary `json:"left"`
	Right          SessionSummary `json:"right"`
	SharedChannels []string       `json:"sharedChannels"`
}

func (s *LogService) CompareSessions(leftID, rightID string) (SessionComparison, error) {
	left, err := s.InspectSession(leftID)
	if err != nil {
		return SessionComparison{}, err
	}
	right, err := s.InspectSession(rightID)
	if err != nil {
		return SessionComparison{}, err
	}
	available := map[string]bool{}
	for _, name := range right.Channels {
		available[name] = true
	}
	out := SessionComparison{Left: left, Right: right, SharedChannels: []string{}}
	for _, name := range left.Channels {
		if available[name] {
			out.SharedChannels = append(out.SharedChannels, name)
		}
	}
	return out, nil
}

func (s *LogService) InspectSession(id string) (SessionSummary, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return SessionSummary{}, err
	}
	path, cleanup, err := storedFile(l, id, 0)
	if err != nil {
		return SessionSummary{}, err
	}
	defer cleanup()
	t, _, err := logfile.Load(path, logfile.Options{})
	if err != nil {
		return SessionSummary{}, err
	}
	out := SessionSummary{ID: id, Rows: len(t.TimeMS), Channels: t.Columns}
	if out.Rows > 1 {
		out.Duration = (t.TimeMS[out.Rows-1] - t.TimeMS[0]) / 1000
	}
	return out, nil
}

func (s *LogService) fileServerTarget() (deviceTarget, *config.FileServer, error) {
	t, err := s.live.target()
	if err != nil {
		return t, nil, err
	}
	fs := t.profile.FileServer
	if fs == nil {
		return t, nil, fmt.Errorf("%s has no fileserver section, so its logs can't be downloaded; see docs/configuration.md", filepath.Base(t.profile.File))
	}
	if !t.addr.IsValid() {
		return t, nil, errors.New("the device's address isn't known yet; connect to it in the Live tab first")
	}
	return t, fs, nil
}

func (s *LogService) RemoteLogs() ([]RemoteLog, error) {
	t, fs, err := s.fileServerTarget()
	if err != nil {
		return nil, err
	}

	s.mu.Lock()
	needEnable := s.serverOn == nil || s.serverOn.addr != t.addr
	s.mu.Unlock()
	if needEnable {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		err := t.sendCommand(ctx, fs.Enable)
		cancel()
		if err != nil {
			return nil, fmt.Errorf("turning on the file server: %w", err)
		}
		s.mu.Lock()
		s.serverOn = &t
		s.mu.Unlock()
	}

	client := fileserver.New(t.addr, fs.Port)
	var names []string
	for attempt := 0; ; attempt++ {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		names, err = client.List(ctx, fs.LogsDir)
		cancel()
		if err == nil || attempt == 12 {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if err != nil {
		return nil, fmt.Errorf("listing logs on %s: %w", t.addr, err)
	}

	logs := []RemoteLog{}
	for _, n := range names {
		if ext := strings.ToLower(filepath.Ext(n)); ext != ".bin" && ext != ".csv" {
			continue
		}
		_, statErr := os.Stat(filepath.Join(t.logsDir, n))
		logs = append(logs, RemoteLog{Name: n, Number: logNumber(n), Date: logDate(n), Downloaded: statErr == nil})
	}
	sort.Slice(logs, func(i, j int) bool { return logs[i].Number > logs[j].Number })
	return logs, nil
}

func (s *LogService) Download(names []string) ([]LocalLog, error) {
	t, fs, err := s.fileServerTarget()
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(t.logsDir, 0o755); err != nil {
		return nil, err
	}
	client := fileserver.New(t.addr, fs.Port)

	var out []LocalLog
	var failed []string
	for i, name := range names {
		p := LogProgress{File: name, Index: i + 1, Count: len(names)}
		report := func(stage, msg string) {
			p.Stage, p.Message = stage, msg
			emit(EventLogProgress, p)
		}

		report("downloading", "")
		dst := filepath.Join(t.logsDir, filepath.Base(name))
		err := client.Download(context.Background(), strings.TrimSuffix(fs.LogsDir, "/")+"/"+name, dst, func(done, total int64) {
			p.Done, p.Total = done, total
			report("downloading", "")
		})
		if err != nil {
			failed = append(failed, name)
			report("error", err.Error())
			continue
		}
		if _, err := s.importSession(dst, "logger", name); err != nil {
			failed = append(failed, name)
			report("error", err.Error())
			continue
		}

		if !strings.EqualFold(filepath.Ext(dst), ".bin") {
			if l, err := localLog(dst); err == nil {
				out = append(out, l)
			}
			report("done", "")
			continue
		}

		report("converting", "")
		c, err := logfile.Convert(dst, t.options())
		if err != nil {
			failed = append(failed, name)
			report("error", err.Error())
			continue
		}
		if l, err := localLog(c.Normalized); err == nil {
			out = append(out, l)
		}
		report("done", "")
	}
	if len(failed) > 0 {
		return out, fmt.Errorf("couldn't get %s", strings.Join(failed, ", "))
	}
	return out, nil
}

func (s *LogService) FinishRemote() error {
	s.mu.Lock()
	t := s.serverOn
	s.serverOn = nil
	s.mu.Unlock()
	if t == nil || t.profile.FileServer == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := t.sendCommand(ctx, t.profile.FileServer.Disable); err != nil {
		return fmt.Errorf("turning off the file server (the logger stays paused until it's off): %w", err)
	}
	return nil
}

func (s *LogService) LocalLogs() ([]LocalLog, error) {
	if err := s.SyncLogsFolder(); err != nil {
		return nil, err
	}
	t, err := s.live.target()
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(t.logsDir)
	if errors.Is(err, os.ErrNotExist) {
		return []LocalLog{}, nil
	}
	if err != nil {
		return nil, err
	}
	logs := []LocalLog{}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		if l, err := localLog(filepath.Join(t.logsDir, e.Name())); err == nil && l.Kind != "" {
			logs = append(logs, l)
		}
	}
	sort.Slice(logs, func(i, j int) bool { return logs[i].Modified > logs[j].Modified })
	return logs, nil
}

func (s *LogService) ConvertLocal(path string) (LocalLog, error) {
	t, err := s.live.target()
	if err != nil {
		return LocalLog{}, err
	}
	c, err := logfile.Convert(path, t.options())
	if err != nil {
		return LocalLog{}, err
	}
	return localLog(c.Normalized)
}

func (s *LogService) PickFile() (string, error) {
	dialog := application.Get().Dialog.OpenFile().
		SetTitle("Open a log").
		AddFilter("Logs (*.csv, *.bin)", "*.csv;*.bin;*.tsv;*.txt").
		AddFilter("All files", "*.*")
	if t, err := s.live.target(); err == nil {
		if _, err := os.Stat(t.logsDir); err == nil {
			dialog.SetDirectory(t.logsDir)
		}
	}
	path, err := dialog.PromptForSingleSelection()
	if err != nil && strings.Contains(strings.ToLower(err.Error()), "cancelled by user") {
		return "", nil
	}
	return path, err
}

func (s *LogService) Load(path string) (*ViewerLog, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return nil, err
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	id, err := l.SourceSession(context.Background(), abs)
	if err != nil {
		return nil, err
	}
	if id != "" {
		deleted, err := l.IsDeleted(context.Background(), id)
		if err != nil {
			return nil, err
		}
		if deleted {
			return nil, fmt.Errorf("source belongs to a removed session; restore it from Trash")
		}
		if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
			return s.OpenSession(id, 0)
		}
	}
	opts := logfile.Options{}
	if t, targetErr := s.live.target(); targetErr == nil {
		opts = t.options()
	}
	if _, _, err := logfile.Load(path, opts); err != nil {
		return nil, err
	}
	session, err := s.recordSource(l, path, "local", path)
	if err != nil {
		return nil, err
	}
	return s.OpenSession(session.ID, 0)
}

func (s *LogService) loadFile(path string) (*ViewerLog, error) {
	opts := logfile.Options{}
	profile := ""
	if t, err := s.live.target(); err == nil {
		opts, profile = t.options(), t.profile.Name
	}
	tab, source, err := logfile.Load(path, opts)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", filepath.Base(path), err)
	}
	if len(tab.TimeMS) == 0 || len(tab.Columns) == 0 {
		return nil, fmt.Errorf("%s has no data", filepath.Base(path))
	}

	rows := len(tab.TimeMS)
	v := &ViewerLog{Name: filepath.Base(path), Source: string(source), Path: path, Rows: rows, DataURL: s.data.Add(tab)}
	if source != logfile.SourceWide {
		hz := opts.Hz
		if hz <= 0 {
			hz = logfile.DefaultHz
		}
		v.Note = fmt.Sprintf("resampled to %d Hz", hz)
		if profile != "" {
			v.Note += ", renames and calibrations from " + profile
		}
	}
	if tab.Note != "" {
		if v.Note != "" {
			v.Note += "; "
		}
		v.Note += tab.Note
	}
	for c, name := range tab.Columns {
		v.Channels = append(v.Channels, ViewerChannel{Name: name, Unit: tab.Units[c]})
	}
	return v, nil
}

func (s *LogService) LogsFolder() (string, error) {
	t, err := s.live.target()
	return t.logsDir, err
}

func (s *LogService) OpenLogsFolder() error {
	t, err := s.live.target()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(t.logsDir, 0o755); err != nil {
		return err
	}
	return application.Get().Env.OpenFileManager(t.logsDir, false)
}

func localLog(path string) (LocalLog, error) {
	st, err := os.Stat(path)
	if err != nil {
		return LocalLog{}, err
	}
	name := filepath.Base(path)
	kind := ""
	switch lower := strings.ToLower(name); {
	case strings.HasSuffix(lower, "_normalized.csv"):
		kind = "normalized"
	case strings.HasSuffix(lower, ".csv"), strings.HasSuffix(lower, ".tsv"):
		kind = "csv"
	case strings.HasSuffix(lower, ".bin"):
		kind = "bin"
	}
	return LocalLog{Name: name, Path: path, Kind: kind, Size: st.Size(), Modified: st.ModTime().UnixMilli()}, nil
}

var (
	logNumberRe = regexp.MustCompile(`data(\d+)\.\w+$`)
	logDateRe   = regexp.MustCompile(`^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})`)
)

func logNumber(name string) int {
	if m := logNumberRe.FindStringSubmatch(name); m != nil {
		n, _ := strconv.Atoi(m[1])
		return n
	}
	return -1
}

func logDate(name string) string {
	if m := logDateRe.FindStringSubmatch(name); m != nil {
		return fmt.Sprintf("%s %s:%s:%s UTC", m[1], m[2], m[3], m[4])
	}
	return ""
}
