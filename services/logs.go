package services

import (
	"context"
	"errors"
	"fmt"
	"io"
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

	mu              sync.Mutex
	serverOn        *deviceTarget
	data            logdata.Store
	scanMu          sync.Mutex
	scanCancel      context.CancelFunc
	scanWG          sync.WaitGroup
	maintenanceWake chan struct{}
}

func NewLogService(live *LiveService) *LogService {
	return &LogService{live: live, maintenanceWake: make(chan struct{}, 1)}
}

func (s *LogService) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	scanCtx, cancel := context.WithCancel(ctx)
	s.scanCancel = cancel
	s.scanWG.Add(2)
	go s.maintenanceWorker(scanCtx)
	go func() {
		defer s.scanWG.Done()
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			if err := s.syncLogsFolder(); err != nil {
				log.Printf("session library scan: %v", err)
			}
			s.wakeMaintenance()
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
	return s.library, s.libraryErr
}

func (s *LogService) Sessions(deleted bool) ([]sessionlibrary.Session, error) {
	if !deleted {
		if err := s.syncLogsFolder(); err != nil {
			return nil, err
		}
	}
	l, err := s.sessionLibrary()
	if err != nil {
		return nil, err
	}
	return l.List(context.Background(), deleted)
}

// syncLogsFolder imports finalized CSVs and records their physical source.
func (s *LogService) syncLogsFolder() error {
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
	recording := s.live.Status().Recording
	for _, entry := range entries {
		path := filepath.Join(folder, entry.Name())
		if entry.IsDir() || !strings.EqualFold(filepath.Ext(path), ".csv") || strings.EqualFold(path, recording) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if time.Since(info.ModTime()) < 2*time.Second {
			continue
		}
		if err := syncFile(context.Background(), l, path, info); err != nil {
			return err
		}
	}
	return nil
}

// syncFile archives a file from the logs folder unless the library already has
// it, its session was removed, or it is still being written.
func syncFile(ctx context.Context, l *sessionlibrary.Library, path string, info os.FileInfo) error {
	tracked, err := l.Tracked(ctx, path, info.Size(), info.ModTime().UnixNano())
	if err != nil || tracked {
		return err
	}
	id, err := l.SourceSession(ctx, path)
	if err != nil {
		return err
	}
	if id != "" {
		deleted, err := l.IsDeleted(ctx, id)
		if err != nil || deleted {
			return err
		}
	}
	data, _, _, err := readSource(path, logfile.Options{})
	if err != nil {
		return l.SourceError(ctx, path, err)
	}
	after, err := os.Stat(path)
	if err != nil {
		return err
	}
	if !sameFile(info, after) {
		return nil
	}
	_, err = archive(ctx, l, id, path, "folder", path, data, after)
	return err
}

func sameFile(a, b os.FileInfo) bool {
	return a.Size() == b.Size() && a.ModTime().Equal(b.ModTime())
}

// archive stores a file's bytes as a new revision and remembers which version
// of the file they came from.
func archive(ctx context.Context, l *sessionlibrary.Library, id, path, source, origin string, data []byte, info os.FileInfo) (sessionlibrary.Session, error) {
	session, err := l.ReplaceBytes(ctx, id, path, source, origin, data)
	if err != nil {
		return session, err
	}
	if err := l.Track(ctx, path, info.Size(), info.ModTime().UnixNano(), session); err != nil {
		return session, err
	}
	return session, l.ClearSourceError(ctx, path)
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
	result, err := s.recordSource(l, path, source, origin, nil)
	return result.session, err
}

// Validate and archive the same bytes even if the source is replaced while parsing.
func readSource(path string, opts logfile.Options) ([]byte, *logfile.Table, logfile.Source, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, nil, "", err
	}
	table, format, err := logfile.LoadBytes(data, filepath.Ext(path), opts)
	return data, table, format, err
}

type recordedSource struct {
	session sessionlibrary.Session
	table   *logfile.Table // nil when the library already has this file
	format  logfile.Source
}

func (s *LogService) recordSource(l *sessionlibrary.Library, path, source, origin string, viewer *viewerOptions) (recordedSource, error) {
	s.scanMu.Lock()
	defer s.scanMu.Unlock()
	ctx := context.Background()
	abs, err := filepath.Abs(path)
	if err != nil {
		return recordedSource{}, err
	}
	id, err := l.SourceSession(ctx, abs)
	if err != nil {
		return recordedSource{}, err
	}
	before, statErr := os.Stat(path)
	if id != "" {
		deleted, err := l.IsDeleted(ctx, id)
		if err != nil {
			return recordedSource{}, err
		}
		if deleted {
			if viewer != nil {
				return recordedSource{}, errors.New("source belongs to a removed session; restore it from Trash")
			}
			return recordedSource{}, fmt.Errorf("source %s belongs to a removed session", path)
		}
		if viewer != nil && errors.Is(statErr, os.ErrNotExist) {
			return recordedSource{session: sessionlibrary.Session{ID: id}}, nil
		}
	}
	if statErr != nil {
		return recordedSource{}, statErr
	}
	if id != "" {
		tracked, err := l.Tracked(ctx, abs, before.Size(), before.ModTime().UnixNano())
		if err != nil {
			return recordedSource{}, err
		}
		if tracked {
			if viewer != nil {
				return recordedSource{session: sessionlibrary.Session{ID: id}}, nil
			}
			session, err := l.Session(ctx, id)
			return recordedSource{session: session}, err
		}
	}
	var opts logfile.Options
	if viewer != nil {
		opts = viewer.opts
	}
	data, table, format, err := readSource(path, opts)
	if err != nil {
		return recordedSource{}, err
	}
	after, err := os.Stat(path)
	if err != nil {
		return recordedSource{}, err
	}
	if !sameFile(before, after) {
		return recordedSource{}, fmt.Errorf("%s changed during import", path)
	}
	session, err := archive(ctx, l, id, abs, source, origin, data, after)
	if err != nil {
		return recordedSource{}, err
	}
	return recordedSource{session, table, format}, nil
}

func (s *LogService) ReplaceSession(id, path string) (sessionlibrary.Session, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	data, _, _, err := readSource(path, logfile.Options{})
	if err != nil {
		return sessionlibrary.Session{}, err
	}
	return l.ReplaceBytes(context.Background(), id, path, "local", path, data)
}

func (s *LogService) OpenSession(id string, revision int) (*ViewerLog, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return nil, err
	}
	return s.openRecording(l, id, revision, s.loadOptions())
}

func (s *LogService) openRecording(l *sessionlibrary.Library, id string, revision int, viewer viewerOptions) (*ViewerLog, error) {
	recording, err := l.ReadRecording(context.Background(), id, revision)
	if err != nil {
		return nil, err
	}
	tab, source, err := logfile.LoadBytes(recording.Data, recording.Suffix, viewer.opts)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", recording.Name, err)
	}
	return s.viewerLog(recording.Name, id, revision, tab, source, viewer)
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

func (s *LogService) InspectSession(id string) (SessionSummary, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return SessionSummary{}, err
	}
	data, suffix, err := l.Read(context.Background(), id, 0)
	if err != nil {
		return SessionSummary{}, err
	}
	t, _, err := logfile.LoadBytes(data, suffix, logfile.Options{})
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
	if err := s.syncLogsFolder(); err != nil {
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
	return chosenPath(dialog.PromptForSingleSelection())
}

// chosenPath reports a canceled file dialog as an empty path; Windows returns
// it as an error.
func chosenPath(path string, err error) (string, error) {
	if err != nil && strings.Contains(strings.ToLower(err.Error()), "cancelled by user") {
		return "", nil
	}
	return path, err
}

// SaveCSV asks where to save text and writes it there. It returns the chosen
// path, or "" if the dialog was canceled.
func (s *LogService) SaveCSV(name, text string) (string, error) {
	path, err := chosenPath(application.Get().Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
		Title:                "Save as CSV",
		Filename:             name,
		Filters:              []application.FileFilter{{DisplayName: "CSV (*.csv)", Pattern: "*.csv"}},
		CanCreateDirectories: true,
	}).PromptForSingleSelection())
	if err != nil || path == "" {
		return "", err
	}
	return path, logfile.WriteFile(path, func(w io.Writer) error {
		_, err := io.WriteString(w, text)
		return err
	})
}

func (s *LogService) Load(path string) (*ViewerLog, error) {
	l, err := s.sessionLibrary()
	if err != nil {
		return nil, err
	}
	viewer := s.loadOptions()
	result, err := s.recordSource(l, path, "local", path, &viewer)
	if err != nil {
		return nil, err
	}
	if result.table == nil {
		// An unchanged file may have a different revision selected in the library.
		return s.openRecording(l, result.session.ID, 0, viewer)
	}
	return s.viewerLog(result.session.Name, result.session.ID, 0, result.table, result.format, viewer)
}

type viewerOptions struct {
	opts    logfile.Options
	profile string
}

func (s *LogService) loadOptions() viewerOptions {
	if t, err := s.live.target(); err == nil {
		return viewerOptions{t.options(), t.profile.Name}
	}
	return viewerOptions{}
}

func (s *LogService) viewerLog(name, id string, revision int, tab *logfile.Table, source logfile.Source, viewer viewerOptions) (*ViewerLog, error) {
	if len(tab.TimeMS) == 0 || len(tab.Columns) == 0 {
		return nil, fmt.Errorf("%s has no data", name)
	}
	path := "library:" + id
	if revision != 0 {
		path += fmt.Sprintf(":%d", revision)
	}
	v := &ViewerLog{Name: name, Source: string(source), Path: path, Rows: len(tab.TimeMS), DataURL: s.data.Add(tab)}
	if source != logfile.SourceWide {
		hz := viewer.opts.Hz
		if hz <= 0 {
			hz = logfile.DefaultHz
		}
		v.Note = fmt.Sprintf("resampled to %d Hz", hz)
		if viewer.profile != "" {
			v.Note += ", renames and calibrations from " + viewer.profile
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
