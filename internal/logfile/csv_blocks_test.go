package logfile

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func TestInMemoryCSVMatchesStreaming(t *testing.T) {
	var long, wide strings.Builder
	long.WriteString("timestamp_ms,id,signal,value\r\n")
	wide.WriteString("time;RPM;Brake;Late;Label\r\nms;rpm;psi;V;\r\n")
	for i := range 60000 {
		// Several values per timestamp, with bad rows and gaps across blocks.
		fmt.Fprintf(&long, "%d,1,Original,%d\r\n", (i/7)*10, i)
		fmt.Fprintf(&wide, "%d;%d;1,2;;track\r\n", i*10, i)
		if i%517 == 0 {
			long.WriteString("bad\n\n0,256,Other,3\n")
			wide.WriteString("bad;time\n\n")
		}
	}
	long.WriteString("0,1,Renamed,7")
	wide.WriteString("5;99;;4,5")
	for name, data := range map[string]string{
		"long":      long.String(),
		"wide":      wide.String(),
		"quoted":    "timestamp_ms,id,signal,value\n0,1,\"RPM,\nraw\",12\n10,1,\"RPM,\nraw\",13",
		"tabs":      "\uFEFFtime\tA\tB\n0\t\t1\r\n1\t2\t\n",
		"long line": "time,A,Text\n0,1," + strings.Repeat("a", 70000) + "\n1,2,ok",
	} {
		t.Run(name, func(t *testing.T) {
			want, source, err := LoadCSV(strings.NewReader(data), Options{})
			if err != nil {
				t.Fatal(err)
			}
			got, format, err := LoadBytes([]byte(data), ".csv", Options{})
			if err != nil {
				t.Fatal(err)
			}
			if format != source || !reflect.DeepEqual(got, want) {
				t.Fatalf("memory and stream differ: %s %d rows %q, want %s %d rows %q", format, len(got.TimeMS), got.Columns, source, len(want.TimeMS), want.Columns)
			}
		})
	}
}
