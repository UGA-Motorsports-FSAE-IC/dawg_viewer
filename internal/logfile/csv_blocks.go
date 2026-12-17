package logfile

import (
	"bytes"
	"encoding/csv"
	"io"
	"runtime"
	"strings"
	"sync"
)

// Each block has a disjoint range in the preallocated output. Rows that
// cannot be parsed are compacted in file order after all readers finish.
type csvBlock struct {
	read       func() ([]string, error)
	start, end int
}

// Extend a proposed split to the next complete line.
func lineBoundary(data []byte, at int) int {
	if at < len(data) {
		if i := bytes.IndexByte(data[at:], '\n'); i >= 0 {
			return at + i + 1
		}
	}
	return len(data)
}

func csvBlocks(cr *csv.Reader, data []byte, width int) []csvBlock {
	cr.ReuseRecord = true
	if data == nil || bytes.IndexByte(data[cr.InputOffset():], '"') >= 0 {
		// Quoted fields may span lines. Keep the standard reader for these
		// and for streams where we cannot inspect the remaining bytes.
		return []csvBlock{{read: cr.Read}}
	}
	body := data[cr.InputOffset():]
	// Avoid goroutines for small files and leave CPU time for live telemetry.
	workers := min(4, runtime.GOMAXPROCS(0), 1+len(body)/(1<<20))
	blocks := make([]csvBlock, 0, workers)
	start := 0
	for left := workers; left > 0; left-- {
		n := lineBoundary(body, len(body)/left)
		part := body[:n]
		end := start + bytes.Count(part, []byte{'\n'})
		if n > 0 && part[n-1] != '\n' {
			end++
		}
		// Don't size the entire matrix from a very wide header and short rows.
		if end > len(data)/width {
			return []csvBlock{{read: cr.Read}}
		}
		blocks = append(blocks, csvBlock{plainRecords(part, byte(cr.Comma)), start, end})
		start, body = end, body[n:]
		if len(body) == 0 {
			break
		}
	}
	return blocks
}

func parseBlocks[T any](blocks []csvBlock, parse func(csvBlock) (T, error)) ([]T, error) {
	if len(blocks) == 1 {
		part, err := parse(blocks[0])
		return []T{part}, err
	}
	parts := make([]T, len(blocks))
	errs := make([]error, len(blocks))
	var wg sync.WaitGroup
	for i, block := range blocks {
		wg.Go(func() { parts[i], errs[i] = parse(block) })
	}
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			return nil, err
		}
	}
	return parts, nil
}

// plainRecords splits blocks of unquoted rows, reusing the field slice.
// Only the current block needs a string copy of the input bytes.
func plainRecords(data []byte, delimiter byte) func() ([]string, error) {
	var block string
	var fields []string
	return func() ([]string, error) {
		for {
			if block == "" {
				if len(data) == 0 {
					return nil, io.EOF
				}
				n := lineBoundary(data, 64*1024)
				block, data = string(data[:n]), data[n:]
			}
			var line string
			line, block, _ = strings.Cut(block, "\n")
			line = strings.TrimSuffix(line, "\r")
			if line == "" {
				continue
			}
			fields = fields[:0]
			for {
				i := strings.IndexByte(line, delimiter)
				if i < 0 {
					fields = append(fields, line)
					return fields, nil
				}
				fields = append(fields, line[:i])
				line = line[i+1:]
			}
		}
	}
}
