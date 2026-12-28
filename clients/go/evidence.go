package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf16"
)

type inspection struct {
	SchemaVersion  int                 `json:"schemaVersion"`
	RequestID      string              `json:"requestId"`
	ReceivedAt     string              `json:"receivedAt"`
	Method         string              `json:"method"`
	Path           string              `json:"path"`
	Query          map[string][]string `json:"query"`
	Headers        map[string]string   `json:"headers"`
	Instance       string              `json:"instance"`
	TLSObservation string              `json:"tlsObservation"`
}

type tlsEvidence struct {
	Handshake             string `json:"handshake"`
	Version               string `json:"version,omitempty"`
	Group                 string `json:"group,omitempty"`
	CertificateValidation string `json:"certificateValidation"`
}

type httpEvidence struct {
	RequestState       string      `json:"requestState"`
	Status             int         `json:"status,omitempty"`
	Inspection         *inspection `json:"inspection,omitempty"`
	ResponseValidation string      `json:"responseValidation"`
	Error              string      `json:"error,omitempty"`
}

type failureInfo struct {
	Stage   string `json:"stage"`
	Message string `json:"message"`
}

type result struct {
	SchemaVersion  int    `json:"schemaVersion"`
	URL            string `json:"url"`
	Mode           string `json:"mode"`
	RequestedGroup string `json:"requestedGroup,omitempty"`
	OK             bool   `json:"ok"`
	TLSVersion     string `json:"tlsVersion,omitempty"`
	Group          string `json:"group,omitempty"`
	HTTPStatus     int    `json:"httpStatus,omitempty"`
	Error          string `json:"error,omitempty"`
	Time           string `json:"time"`
	ScenarioID     string `json:"scenarioId"`
	Tool           struct {
		Name      string `json:"name"`
		Version   string `json:"version"`
		GoVersion string `json:"goVersion"`
	} `json:"tool"`
	DeclaredConfig struct {
		Source        string `json:"source"`
		MinTLSVersion string `json:"minTlsVersion"`
	} `json:"declaredConfig"`
	TLS     tlsEvidence  `json:"tls"`
	HTTP    httpEvidence `json:"http"`
	Failure *failureInfo `json:"failure,omitempty"`
}

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func validateInspectionRequest(value *inspection, target *url.URL) error {
	path := target.EscapedPath()
	if path == "" {
		path = "/"
	}
	if value.Method != "GET" || value.Path != path {
		return errors.New("application request does not match target URL")
	}
	query, err := url.ParseQuery(strings.ReplaceAll(target.RawQuery, ";", "%3B"))
	if err != nil {
		return errors.New("invalid request query")
	}
	expected := make(map[string][]string)
	for _, key := range []string{"scenario", "marker"} {
		if items, ok := query[key]; ok {
			for _, item := range items[:min(len(items), 16)] {
				units := utf16.Encode([]rune(item))
				expected[key] = append(expected[key], string(utf16.Decode(units[:min(len(units), 256)])))
			}
		}
	}
	if len(expected) != len(value.Query) {
		return errors.New("application query does not match target URL")
	}
	for key, items := range expected {
		if !slices.Equal(items, value.Query[key]) {
			return errors.New("application query does not match target URL")
		}
	}
	return nil
}

func parseInspection(data []byte) (*inspection, error) {
	var value inspection
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&value); err != nil {
		return nil, errors.New("response is not an Inspection object")
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return nil, errors.New("trailing response data")
	}
	// encoding/json accepts null for string fields; validate types before using coerced values.
	var raw map[string]any
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, errors.New("invalid response JSON")
	}
	rawQuery, queryOK := raw["query"].(map[string]any)
	rawHeaders, headersOK := raw["headers"].(map[string]any)
	if !queryOK || !headersOK {
		return nil, errors.New("query and headers must be objects")
	}
	for _, entry := range rawQuery {
		values, ok := entry.([]any)
		if !ok {
			return nil, errors.New("query entries must be arrays")
		}
		for _, v := range values {
			if _, ok := v.(string); !ok {
				return nil, errors.New("query values must be strings")
			}
		}
	}
	for _, v := range rawHeaders {
		if _, ok := v.(string); !ok {
			return nil, errors.New("header values must be strings")
		}
	}
	if value.SchemaVersion != 1 || !uuidPattern.MatchString(value.RequestID) ||
		value.Method != "GET" || !strings.HasPrefix(value.Path, "/") || len(value.Path) > 2048 ||
		value.Query == nil || value.Headers == nil || value.Instance == "" || len([]rune(value.Instance)) > 256 ||
		value.TLSObservation != "unavailable-at-worker" {
		return nil, errors.New("response does not satisfy the Inspection contract")
	}
	if _, err := time.Parse(time.RFC3339Nano, value.ReceivedAt); err != nil || !strings.HasSuffix(value.ReceivedAt, "Z") {
		return nil, errors.New("invalid response timestamp")
	}
	for key, values := range value.Query {
		if (key != "scenario" && key != "marker") || len(values) > 16 {
			return nil, errors.New("unexpected response query")
		}
		for _, v := range values {
			if len([]rune(v)) > 256 {
				return nil, errors.New("response query exceeds limit")
			}
		}
	}
	allowed := map[string]bool{"host": true, "accept": true, "content-type": true, "x-demo-marker": true,
		"x-forwarded-proto": true, "x-forwarded-port": true, "x-original-host": true}
	for key, v := range value.Headers {
		if !allowed[key] || len([]rune(v)) > 256 {
			return nil, errors.New("unexpected response header")
		}
	}
	return &value, nil
}
