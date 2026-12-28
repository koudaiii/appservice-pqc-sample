package main

import (
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync/atomic"
	"testing"
	"time"
)

func startControlServer(t *testing.T, cfg *tls.Config) (string, *x509.CertPool, *atomic.Int64) {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{
		SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "localhost"},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour),
		DNSNames: []string{"localhost"}, IPAddresses: []net.IP{net.ParseIP("127.0.0.1")},
		KeyUsage:    x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, template, template, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	count := &atomic.Int64{}
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		count.Add(1)
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(fixedInspection))
	}))
	srv.Config.ErrorLog = log.New(io.Discard, "", 0)
	srv.TLS = cfg.Clone()
	srv.TLS.Certificates = []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key}}
	srv.StartTLS()
	t.Cleanup(srv.Close)
	roots := x509.NewCertPool()
	roots.AddCert(srv.Certificate())
	return srv.URL, roots, count
}

func TestOnlyControlMatrix(t *testing.T) {
	for _, control := range []struct {
		name string
		cfg  *tls.Config
		ok   bool
		sent string
		n    int64
	}{
		{"hybrid", &tls.Config{MinVersion: tls.VersionTLS13, CurvePreferences: []tls.CurveID{tls.X25519MLKEM768}}, true, "sent", 1},
		{"classical", &tls.Config{MinVersion: tls.VersionTLS13, CurvePreferences: []tls.CurveID{tls.X25519, tls.CurveP256}}, false, "not-sent", 0},
		{"tls12", &tls.Config{MinVersion: tls.VersionTLS12, MaxVersion: tls.VersionTLS12}, false, "not-sent", 0},
	} {
		t.Run(control.name, func(t *testing.T) {
			url, roots, requests := startControlServer(t, control.cfg)
			r := probe(context.Background(), probeOptions{URL: url, Mode: "only", RootCAs: roots})
			if r.OK != control.ok || r.HTTP.RequestState != control.sent || requests.Load() != control.n {
				t.Fatalf("want ok=%v sent=%s count=%d, got %+v count=%d", control.ok, control.sent, control.n, r, requests.Load())
			}
		})
	}
}

func TestOnlyOffersRequestedHybridGroup(t *testing.T) {
	for _, group := range []tls.CurveID{tls.SecP256r1MLKEM768, tls.SecP384r1MLKEM1024} {
		t.Run(group.String(), func(t *testing.T) {
			cfg := &tls.Config{
				MinVersion:       tls.VersionTLS13,
				CurvePreferences: []tls.CurveID{group},
				GetConfigForClient: func(hello *tls.ClientHelloInfo) (*tls.Config, error) {
					if !slices.Equal(hello.SupportedCurves, []tls.CurveID{group}) ||
						!slices.Equal(hello.SupportedVersions, []uint16{tls.VersionTLS13}) {
						t.Errorf("want only TLS 1.3 and %v, got %v and %v", group, hello.SupportedVersions, hello.SupportedCurves)
					}
					return nil, nil
				},
			}
			url, roots, requests := startControlServer(t, cfg)
			r := probe(context.Background(), probeOptions{
				URL: url + "/api/inspect", Mode: "only", RequestedGroup: group.String(), RootCAs: roots,
			})
			if !r.OK || r.TLS.Group != group.String() || r.TLS.CertificateValidation != "passed" ||
				r.HTTP.ResponseValidation != "valid" || requests.Load() != 1 {
				t.Fatalf("want one certificate-verified %v connection carrying HTTP, got %+v", group, r)
			}
		})
	}
}

func TestClassicalControlIsReachable(t *testing.T) {
	for _, control := range []struct{ mode, scenario string }{
		{mode: "classical"},
		{mode: "tls12", scenario: "minimum-tls-version"},
	} {
		t.Run(control.mode, func(t *testing.T) {
			cfg := &tls.Config{MinVersion: tls.VersionTLS13, CurvePreferences: []tls.CurveID{tls.X25519}}
			if control.mode == "tls12" {
				cfg.MinVersion, cfg.MaxVersion = tls.VersionTLS12, tls.VersionTLS12
				cfg.CipherSuites = []uint16{tls.TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256, tls.TLS_RSA_WITH_AES_128_GCM_SHA256}
			}
			url, roots, requests := startControlServer(t, cfg)
			r := probe(context.Background(), probeOptions{URL: url, Mode: control.mode, ScenarioID: control.scenario, RootCAs: roots})
			if !r.OK || requests.Load() != 1 {
				t.Fatalf("negative control must itself be reachable: %+v", r)
			}
		})
	}
}

func TestFailedPositiveControlIsNotConformance(t *testing.T) {
	url, _, requests := startControlServer(t, &tls.Config{MinVersion: tls.VersionTLS13, CurvePreferences: []tls.CurveID{tls.X25519MLKEM768}})
	r := probe(context.Background(), probeOptions{URL: url, Mode: "only"})
	if r.Failure == nil || r.Failure.Stage != "certificate" || requests.Load() != 0 || r.OK {
		t.Fatalf("untrusted positive control is not evidence of PQC rejection: %+v", r)
	}
}
