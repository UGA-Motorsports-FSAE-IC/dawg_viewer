package services

import (
	"context"
	"testing"
	"time"

	"dawg_viewer/internal/maintenance"
)

func TestMaintenanceWorker(t *testing.T) {
	s := NewLogService(NewLiveService(t.TempDir()))
	ctx, cancel := context.WithCancel(context.Background())
	defer s.ServiceShutdown()
	defer cancel()
	l, err := s.sessionLibrary()
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"2026-01-01_03-00-00_live_g26.csv", "2026-01-01_03-00-00_live_uno-q-sim.csv"} {
		if _, err = l.ReplaceBytes(ctx, "", name, "folder", name, []byte("time,RPM\n0,900\n1,1000\n")); err != nil {
			t.Fatal(err)
		}
	}
	b := maintenance.Book{Vehicles: []maintenance.Vehicle{{ID: "car", Name: "Car", Running: 500, High: 10000, Hot: 80, Cold: 40, RPM: "RPM", Unit: "km/h", Auto: true}}}
	if err = s.SaveMaintenance(b, "Set up car"); err != nil {
		t.Fatal(err)
	}
	snapshot, err := s.Maintenance()
	if err != nil || len(snapshot.Records) != 2 {
		t.Fatalf("%v, %v", snapshot, err)
	}
	var pending, sample int
	for _, r := range snapshot.Records {
		if r.Pending {
			pending++
		}
		if r.Sample && r.Excluded {
			sample++
		}
	}
	if pending != 1 || sample != 1 {
		t.Fatalf("unexpected initial state %+v", snapshot.Records)
	}
	s.scanWG.Add(1)
	go s.maintenanceWorker(ctx)
	limit := time.Now().Add(5 * time.Second)
	for time.Now().Before(limit) {
		snapshot, err = s.Maintenance()
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range snapshot.Records {
			if !r.Sample && !r.Pending && r.Report.Duration == 1000 {
				return
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("worker did not cache usage")
}

func TestMaintenanceRevisionLifecycle(t *testing.T) {
	root := t.TempDir()
	s := NewLogService(NewLiveService(root))
	ctx := context.Background()
	l, err := s.sessionLibrary()
	if err != nil {
		t.Fatal(err)
	}
	const name = "2026-02-13_01-02-03_live_g26.csv"
	first, err := l.ReplaceBytes(ctx, "", name, "folder", name, []byte("time,RPM\n0,800\n1,800\n"))
	if err != nil {
		t.Fatal(err)
	}
	b := maintenance.Book{Vehicles: []maintenance.Vehicle{{ID: "car", Name: "Car", Running: 500, High: 10000, Hot: 80, Cold: 40, RPM: "RPM", Unit: "km/h", Auto: true}}}
	if err = s.SaveMaintenance(b, "Vehicle"); err != nil {
		t.Fatal(err)
	}
	if err = s.SaveMaintenance(b, "Stale"); err == nil {
		t.Fatal("lost update")
	}
	get := func() maintenance.Snapshot {
		t.Helper()
		if _, err := s.maintenanceSnapshot(ctx, true); err != nil {
			t.Fatal(err)
		}
		data, err := s.Maintenance()
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range data.Records {
			if r.Pending {
				t.Fatal("expected cached report")
			}
		}
		return data
	}
	data := get()
	r := data.Records[0]
	if r.Vehicle != "car" || r.Start != time.Date(2026, 2, 13, 1, 2, 3, 0, time.UTC).UnixMilli() || r.Report.Duration != 1000 {
		t.Fatalf("%+v", r)
	}
	b = data.Book
	b.Parts = []maintenance.Part{{ID: "p", Name: "Engine", State: "Spare"}}
	b.Fits = []maintenance.Fit{{ID: "fit", Part: "p", Vehicle: "car", Start: r.Start + 500}}
	if err = s.SaveMaintenance(b, "Fit"); err != nil {
		t.Fatal(err)
	}
	data = get()
	if len(data.Records[0].Report.Segments) != 2 {
		t.Fatal("backdated fit did not split usage")
	}
	second, err := l.ReplaceBytes(ctx, first.ID, "other.csv", "local", "other.csv", []byte("time,RPM\n0,800\n2,800\n"))
	if err != nil {
		t.Fatal(err)
	}
	data = get()
	r = data.Records[0]
	if r.Revision != second.Revision || r.Vehicle != "" || r.Start != 0 {
		t.Fatalf("wrong revision or guessed from import %+v", r)
	}
	b = data.Book
	b.Choices = []maintenance.Choice{{Session: first.ID, Revision: r.Revision, Exclude: true}}
	if err = s.SaveMaintenance(b, "Exclude"); err != nil {
		t.Fatal(err)
	}
	if !get().Records[0].Excluded {
		t.Fatal("exclusion ignored")
	}
	if err = l.SelectRevision(ctx, first.ID, first.Revision); err != nil {
		t.Fatal(err)
	}
	if get().Records[0].Excluded {
		t.Fatal("exclusion leaked between revisions")
	}
	if err = l.Trash(ctx, first.ID); err != nil {
		t.Fatal(err)
	}
	if len(get().Records) != 0 {
		t.Fatal("trashed usage")
	}
	if err = l.Restore(ctx, first.ID); err != nil {
		t.Fatal(err)
	}
	if err = s.RecalculateMaintenance(); err != nil {
		t.Fatal(err)
	}
	if len(get().Records) != 1 {
		t.Fatal("missing restored recording")
	}
	if err = s.ServiceShutdown(); err != nil {
		t.Fatal(err)
	}
	s = NewLogService(NewLiveService(root))
	defer s.ServiceShutdown()
	if changed, e := s.MaintenanceHistory(); e != nil || len(changed) != 3 {
		t.Fatalf("history %v %v", changed, e)
	}
	if old, e := s.MaintenanceVersion(1); e != nil || len(old.Parts) != 0 || old.Version != 1 {
		t.Fatalf("audit %v %v", old, e)
	}
	if data := get(); len(data.Book.Fits) != 1 || len(data.Records[0].Report.Segments) != 2 {
		t.Fatal("reopen failed")
	}
}
