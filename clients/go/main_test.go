package main

import (
	"bytes"
	"crypto/tls"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestCLIArgumentsAndOldModes(t *testing.T) {
	for _, args := range [][]string{
		{}, {"-url", "http://example.test"}, {"-url", "https://example.test", "-mode", "invalid"},
		{"-url", "https://example.test", "-scenario", "H2"}, {"-url", "https://example.test", "-declared-min-tls", "1.0"},
		{"-url", "https://example.test", "-group", "X25519"},
		{"-url", "https://example.test", "-mode", "classical", "-group", "SecP256r1MLKEM768"},
	} {
		var out, errOut bytes.Buffer
		if code := runCLI(args, &out, &errOut); code != 2 {
			t.Fatalf("%v: want argument error 2, got %d", args, code)
		}
	}
	for _, mode := range []string{"only", "preferred"} {
		srv, _ := probeServer(t, nil)
		var out, errOut bytes.Buffer
		code := runCLI([]string{"-url", srv.URL, "-mode", mode}, &out, &errOut)
		var r result
		if json.Unmarshal(out.Bytes(), &r) != nil || r.Mode != mode || code != 1 {
			t.Fatalf("old flags must still produce JSON on failure: code=%d out=%s", code, &out)
		}
	}
}

func TestCLIRecordsRejectedRequestedGroup(t *testing.T) {
	url, _, requests := startControlServer(t, &tls.Config{MaxVersion: tls.VersionTLS12})
	var out, errOut bytes.Buffer
	if code := runCLI([]string{"-url", url, "-group", "SecP256r1MLKEM768"}, &out, &errOut); code != 1 {
		t.Fatalf("want handshake failure exit 1, got %d: %s", code, &errOut)
	}
	var r result
	if err := json.Unmarshal(out.Bytes(), &r); err != nil {
		t.Fatal(err)
	}
	if r.RequestedGroup != "SecP256r1MLKEM768" || r.TLS.Group != "" || r.TLS.Handshake != "failed" ||
		r.Failure == nil || r.Failure.Stage != "tls" || r.Failure.Message != "remote error: tls: protocol version not supported" ||
		r.HTTP.RequestState != "not-sent" || requests.Load() != 0 {
		t.Fatalf("failed TLS must record the requested group and peer alert, without sending HTTP: %+v", r)
	}
}

func TestCLIOutputIsPrivateAndNeverOverwritten(t *testing.T) {
	srv, _ := probeServer(t, nil)
	path := filepath.Join(t.TempDir(), "evidence.json")
	var out, errOut bytes.Buffer
	if code := runCLI([]string{"-url", srv.URL, "-output", path}, &out, &errOut); code != 1 {
		t.Fatalf("untrusted certificate must fail: %d", code)
	}
	data, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(data, out.Bytes()) {
		t.Fatalf("file and stdout must contain the same evidence: %v", err)
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("evidence should be owner-only: %v", err)
	}
	if code := runCLI([]string{"-url", srv.URL, "-output", path}, &out, &errOut); code != 1 {
		t.Fatalf("output collision must fail: %d", code)
	}
	after, _ := os.ReadFile(path)
	if !bytes.Equal(data, after) {
		t.Fatal("existing evidence was overwritten")
	}
}
