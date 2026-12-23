package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"runtime"
	"strings"
	"sync"
	"time"
)

var version = "dev"
var errNotHybrid = errors.New("negotiated key exchange is not X25519MLKEM768")

type probeOptions struct {
	URL, Mode, ScenarioID, DeclaredMinTLS, Marker string
	RootCAs                                       *x509.CertPool
}

func validateOptions(opts probeOptions) error {
	u, err := url.Parse(opts.URL)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return errors.New("provide an HTTPS URL without user information or a fragment")
	}
	switch opts.Mode {
	case "only", "preferred", "classical", "tls12":
	default:
		return errors.New("mode must be only, preferred, classical or tls12")
	}
	switch opts.ScenarioID {
	case "", "compatible-client", "tls13-does-not-require-pqc", "client-requires-pqc", "worker-boundary", "minimum-tls-version":
	default:
		return errors.New("unknown scenario identifier")
	}
	switch opts.DeclaredMinTLS {
	case "", "unknown", "1.2", "1.3":
	default:
		return errors.New("declared minimum TLS must be 1.2, 1.3 or unknown")
	}
	if len(opts.Marker) > 256 || strings.ContainsAny(opts.Marker, "\r\n") {
		return errors.New("marker must be at most 256 bytes without line breaks")
	}
	return nil
}

func failureStage(err error, fallback string) string {
	var dns *net.DNSError
	var verify *tls.CertificateVerificationError
	var authority x509.UnknownAuthorityError
	var hostname x509.HostnameError
	var invalid x509.CertificateInvalidError
	if errors.As(err, &dns) {
		return "dns"
	}
	if errors.As(err, &verify) || errors.As(err, &authority) || errors.As(err, &hostname) || errors.As(err, &invalid) {
		return "certificate"
	}
	return fallback
}

func probe(ctx context.Context, opts probeOptions) result {
	r := result{SchemaVersion: 1, URL: opts.URL, Mode: opts.Mode, Time: time.Now().UTC().Format(time.RFC3339Nano), ScenarioID: opts.ScenarioID}
	r.Tool.Name, r.Tool.Version, r.Tool.GoVersion = "appservice-pqc-client", version, runtime.Version()
	r.DeclaredConfig.Source, r.DeclaredConfig.MinTLSVersion = "user", opts.DeclaredMinTLS
	if r.DeclaredConfig.MinTLSVersion == "" {
		r.DeclaredConfig.MinTLSVersion = "unknown"
	}
	r.TLS = tlsEvidence{Handshake: "not-started", CertificateValidation: "not-observed"}
	r.HTTP = httpEvidence{RequestState: "not-sent", ResponseValidation: "not-received"}
	if err := validateOptions(opts); err != nil {
		r.Error, r.Failure = err.Error(), &failureInfo{Stage: "input", Message: err.Error()}
		return r
	}
	cfg := &tls.Config{MinVersion: tls.VersionTLS13, RootCAs: opts.RootCAs}
	switch opts.Mode {
	case "only":
		cfg.CurvePreferences = []tls.CurveID{tls.X25519MLKEM768}
	case "classical":
		cfg.CurvePreferences = []tls.CurveID{tls.X25519, tls.CurveP256}
	case "tls12":
		cfg.MinVersion, cfg.MaxVersion = tls.VersionTLS12, tls.VersionTLS12
	}
	var mu sync.Mutex
	probeContext := ctx
	phase := "connect"
	observedTLS := r.TLS
	requestState := "not-sent"
	var dialFailure *failureInfo
	transport := &http.Transport{
		DisableKeepAlives: true,
		DialTLSContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			defer cancel()
			stopCancellation := context.AfterFunc(probeContext, cancel)
			defer stopCancellation()
			markFailure := func(err error, fallback string) {
				mu.Lock()
				defer mu.Unlock()
				dialFailure = &failureInfo{Stage: failureStage(err, fallback), Message: err.Error()}
				if fallback == "tls" {
					observedTLS.Handshake = "failed"
				}
				if dialFailure.Stage == "certificate" {
					observedTLS.CertificateValidation = "failed"
				}
			}
			raw, err := (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, network, addr)
			if err != nil {
				markFailure(err, "connect")
				return nil, err
			}
			config := cfg.Clone()
			config.ServerName, _, err = net.SplitHostPort(addr)
			if err != nil {
				raw.Close()
				markFailure(err, "connect")
				return nil, err
			}
			conn := tls.Client(raw, config)
			mu.Lock()
			phase = "tls"
			mu.Unlock()
			if err := conn.HandshakeContext(ctx); err != nil {
				conn.Close()
				markFailure(err, "tls")
				return nil, err
			}
			state := conn.ConnectionState()
			mu.Lock()
			observedTLS = tlsEvidence{Handshake: "succeeded", Version: tls.VersionName(state.Version),
				Group: state.CurveID.String(), CertificateValidation: "passed"}
			mu.Unlock()
			if opts.Mode == "only" && state.CurveID != tls.X25519MLKEM768 {
				conn.Close()
				err := fmt.Errorf("%w (got %v)", errNotHybrid, state.CurveID)
				markFailure(err, "tls")
				return nil, err
			}
			mu.Lock()
			requestState = "unknown"
			phase = "http"
			mu.Unlock()
			return conn, nil
		},
	}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 30 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	trace := &httptrace.ClientTrace{WroteRequest: func(info httptrace.WroteRequestInfo) {
		mu.Lock()
		defer mu.Unlock()
		if info.Err == nil {
			requestState = "sent"
		} else {
			requestState = "unknown"
		}
	}}
	req, err := http.NewRequestWithContext(httptrace.WithClientTrace(ctx, trace), http.MethodGet, opts.URL, nil)
	if err != nil {
		r.Error, r.Failure = err.Error(), &failureInfo{Stage: "input", Message: err.Error()}
		return r
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("X-Demo-Marker", opts.Marker)
	resp, err := client.Do(req)
	mu.Lock()
	r.TLS, r.HTTP.RequestState, r.Failure = observedTLS, requestState, dialFailure
	activePhase := phase
	mu.Unlock()
	r.TLSVersion, r.Group = r.TLS.Version, r.TLS.Group
	if err != nil {
		r.Error = err.Error()
		if r.Failure == nil {
			r.Failure = &failureInfo{Stage: failureStage(err, activePhase), Message: err.Error()}
		}
		if activePhase == "tls" && r.TLS.Handshake == "not-started" {
			r.TLS.Handshake = "failed"
		}
		return r
	}
	defer resp.Body.Close()
	r.HTTPStatus, r.HTTP.Status = resp.StatusCode, resp.StatusCode
	r.OK = resp.StatusCode < 500 && (opts.Mode != "only" || r.Group == "X25519MLKEM768")
	data, err := io.ReadAll(io.LimitReader(resp.Body, 65537))
	if err != nil {
		r.OK, r.Error = false, err.Error()
		r.Failure = &failureInfo{Stage: "http", Message: err.Error()}
		return r
	}
	r.HTTP.ResponseValidation = "invalid"
	mediaType, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if len(data) > 65536 {
		err = errors.New("response exceeds 64 KiB")
	} else if mediaType != "application/json" {
		err = errors.New("response is not application/json")
	} else {
		r.HTTP.Inspection, err = parseInspection(data)
		if err == nil {
			err = validateInspectionRequest(r.HTTP.Inspection, req.URL)
			if err != nil {
				r.HTTP.Inspection = nil
			}
		}
	}
	if err != nil {
		r.HTTP.Error = err.Error()
		r.Failure = &failureInfo{Stage: "response", Message: err.Error()}
	} else {
		r.HTTP.ResponseValidation = "valid"
	}
	return r
}
