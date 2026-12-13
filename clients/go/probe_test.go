package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const fixedInspection = `{"schemaVersion":1,"requestId":"11111111-1111-4111-8111-111111111111","receivedAt":"2026-12-06T14:00:00Z","method":"GET","path":"/api/inspect","query":{},"headers":{"x-demo-marker":"hello"},"instance":"demo-a","tlsObservation":"unavailable-at-worker"}`

func probeServer(t *testing.T, handler http.HandlerFunc) (*httptest.Server, *x509.CertPool) {
	t.Helper()
	srv := httptest.NewUnstartedServer(handler)
	srv.TLS = &tls.Config{MinVersion: tls.VersionTLS13, CurvePreferences: []tls.CurveID{tls.X25519MLKEM768}}
	srv.StartTLS()
	t.Cleanup(srv.Close)
	roots := x509.NewCertPool()
	roots.AddCert(srv.Certificate())
	return srv, roots
}

func TestProbeCorrelatesTLSAndInspection(t *testing.T) {
	var requests atomic.Int64
	srv, roots := probeServer(t, func(w http.ResponseWriter, req *http.Request) {
		requests.Add(1)
		if req.Header.Get("X-Demo-Marker") != "hello" || req.TLS.CurveID != tls.X25519MLKEM768 {
			t.Error("marker and TLS group must reach the same server request")
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(fixedInspection))
	})
	r := probe(context.Background(), probeOptions{
		URL: srv.URL + "/api/inspect", Mode: "only", RootCAs: roots,
		ScenarioID: "compatible-client", DeclaredMinTLS: "1.3", Marker: "hello",
	})
	if !r.OK || r.Group != "X25519MLKEM768" || r.HTTP.Inspection == nil ||
		r.HTTP.Inspection.RequestID != "11111111-1111-4111-8111-111111111111" {
		t.Fatalf("TLS and response must describe one request: %+v", r)
	}
	if r.HTTP.RequestState != "sent" || r.HTTP.ResponseValidation != "valid" || requests.Load() != 1 {
		t.Fatalf("unexpected request evidence: %+v, requests=%d", r.HTTP, requests.Load())
	}
	if r.TLS.CertificateValidation != "passed" || r.DeclaredConfig.Source != "user" {
		t.Fatalf("missing source or certificate evidence: %+v", r)
	}
}

func TestProbeDoesNotFollowRedirects(t *testing.T) {
	var requests atomic.Int64
	srv, roots := probeServer(t, func(w http.ResponseWriter, req *http.Request) {
		requests.Add(1)
		http.Redirect(w, req, "/redirected", 302)
	})
	r := probe(context.Background(), probeOptions{URL: srv.URL, Mode: "only", RootCAs: roots})
	if r.HTTPStatus != 302 || requests.Load() != 1 {
		t.Fatalf("must record the original response, not redirect: %+v", r)
	}
}

func TestProbeRejectsMismatchedApplicationEvidence(t *testing.T) {
	for _, response := range []string{
		strings.Replace(fixedInspection, `"/api/inspect"`, `"/another-app"`, 1),
		strings.Replace(fixedInspection, `"query":{}`, `"query":{"scenario":["other"]}`, 1),
		fixedInspection,
	} {
		srv, roots := probeServer(t, func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.Write([]byte(response))
		})
		r := probe(context.Background(), probeOptions{
			URL: srv.URL + "/api/inspect?scenario=compatible-client", Mode: "only", RootCAs: roots,
		})
		if !r.OK || r.HTTP.ResponseValidation != "invalid" || r.HTTP.Inspection != nil {
			t.Fatalf("legacy HTTP success must not validate unrelated app evidence: %+v", r)
		}
	}
}

func TestProbeCorrelatesLiteralSemicolonInQuery(t *testing.T) {
	srv, roots := probeServer(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(strings.Replace(fixedInspection, `"query":{}`, `"query":{"marker":["one;two"]}`, 1)))
	})
	r := probe(context.Background(), probeOptions{
		URL: srv.URL + "/api/inspect?marker=one;two", Mode: "only", RootCAs: roots,
	})
	if r.HTTP.ResponseValidation != "valid" {
		t.Fatalf("URLSearchParams treats a semicolon as query data: %+v", r.HTTP)
	}
}

func TestProbePreservesLegacySuccessForNonInspectionResponses(t *testing.T) {
	for _, response := range []struct {
		name, contentType, body string
	}{
		{"html", "text/html", "<h1>ok</h1>"},
		{"oversize", "application/json", strings.Repeat("x", 65537)},
		{"missing fields", "application/json", `{}`},
		{"wrong types", "application/json", strings.Replace(fixedInspection, `"query":{}`, `"query":[]`, 1)},
		{"oversize instance", "application/json", strings.Replace(fixedInspection, `"demo-a"`, `"`+strings.Repeat("x", 257)+`"`, 1)},
		{"trailing bracket", "application/json", fixedInspection + "]"},
		{"trailing brace", "application/json", fixedInspection + "}"},
		{"null query array", "application/json", strings.Replace(fixedInspection, `"query":{}`, `"query":{"marker":null}`, 1)},
		{"null query item", "application/json", strings.Replace(fixedInspection, `"query":{}`, `"query":{"marker":[null]}`, 1)},
		{"null header", "application/json", strings.Replace(fixedInspection, `"x-demo-marker":"hello"`, `"x-demo-marker":null`, 1)},
	} {
		t.Run(response.name, func(t *testing.T) {
			srv, roots := probeServer(t, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", response.contentType)
				w.Write([]byte(response.body))
			})
			r := probe(context.Background(), probeOptions{URL: srv.URL, Mode: "only", RootCAs: roots})
			if !r.OK || r.HTTP.ResponseValidation != "invalid" || r.HTTP.Inspection != nil {
				t.Fatalf("legacy HTTP success is not inspection validation: %+v", r)
			}
		})
	}
}

func TestProbeRejectsUnsafeTargetsBeforeSending(t *testing.T) {
	for _, url := range []string{"http://example.test/", "https://user:password@example.test/", "https://example.test/#secret"} {
		r := probe(context.Background(), probeOptions{URL: url, Mode: "only"})
		if r.OK || r.HTTP.RequestState != "not-sent" || r.Failure == nil || r.Failure.Stage != "input" {
			t.Fatalf("unsafe target must fail before HTTP: %+v", r)
		}
	}
}

func TestProbeCertificateFailureNeverSendsHTTP(t *testing.T) {
	var requests atomic.Int64
	srv, _ := probeServer(t, func(http.ResponseWriter, *http.Request) { requests.Add(1) })
	r := probe(context.Background(), probeOptions{URL: srv.URL, Mode: "only"})
	if r.OK || requests.Load() != 0 || r.HTTP.RequestState != "not-sent" ||
		r.Failure == nil || r.Failure.Stage != "certificate" || r.TLS.CertificateValidation != "failed" {
		t.Fatalf("certificate verification must remain enabled: %+v", r)
	}
}

func TestProbeTimeoutAndFailureClassification(t *testing.T) {
	srv, roots := probeServer(t, func(w http.ResponseWriter, req *http.Request) {
		<-req.Context().Done()
	})
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	r := probe(ctx, probeOptions{URL: srv.URL, Mode: "only", RootCAs: roots})
	if r.OK || r.Failure == nil || r.Failure.Stage != "http" || r.TLS.Handshake != "succeeded" {
		t.Fatalf("response timeout is not a PQC rejection: %+v", r)
	}

	if failureStage(&net.DNSError{Err: "no such host", Name: "demo.invalid"}, "connect") != "dns" {
		t.Fatal("DNS errors must be distinguishable from TLS errors")
	}
}

func TestProbeCancellationDuringTLS(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	firstByte := make(chan struct{})
	release := make(chan struct{})
	t.Cleanup(func() { close(release) })
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		var data [1]byte
		if _, err := conn.Read(data[:]); err == nil {
			close(firstByte)
		}
		<-release
	}()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan result, 1)
	go func() {
		done <- probe(ctx, probeOptions{URL: "https://" + listener.Addr().String(), Mode: "only"})
	}()
	select {
	case <-firstByte:
	case <-time.After(5 * time.Second):
		t.Fatal("client never started TLS")
	}
	cancel()
	r := <-done
	if r.TLS.Handshake != "failed" || r.Failure == nil || r.Failure.Stage != "tls" || r.HTTP.RequestState != "not-sent" {
		t.Fatalf("cancelled ClientHello is a TLS failure, not unstarted HTTP: %+v", r)
	}
}
