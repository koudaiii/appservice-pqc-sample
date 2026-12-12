# App Service PQC Design Lab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App Service 提供者が、通信区間の予測・実リクエストの応答・TLS の観測証拠から、PQC 対応の設計判断を再現できる公開教材を作る。

**Architecture:** 静的サイトが条件ごとの予測と単発のアプリ呼び出しを提供し、Go CLI が同一接続の TLS 情報とアプリ応答を JSON 保存する。証拠はブラウザー内に読み込み、予測と照合する。App Service 上の Node.js アプリは安全な受信情報を HTML / JSON で返すが、元のクライアント接続の鍵交換は判定しない。

**Tech Stack:** Node.js 22 以上の標準 HTTP / test モジュール、Go 1.25 以上の標準ライブラリ、HTML / CSS / JavaScript ES modules、Bicep、既存 Bash / Python テスト。UI の開発時検証のみ Playwright。

**Spec:** `docs/superpowers/specs/2026-12-06-appservice-pqc-lab-design.md`

## Global Constraints

- 「App Service 直結を実機検証する。Front Door と Application Gateway は初版の構築・検証・シミュレーションの対象外。」
- 「リクエストの大量送信や負荷試験機能は不要。基本操作は 1 件ずつとする。」
- 「テーマは『TLS 1.3 で PQC を必須化できるか』『Does TLS 1.3 require PQC?』のように内容だけを表示し、`H2`、`検証 2`、`Test 2` などの接頭辞や番号は付けない。」
- 「証明書検証は常時有効とする。リダイレクトを自動追跡せず、最初の接続先と応答を記録する。」
- 「hybrid-only は確立後の検査を HTTP 送信前に実行し、不成立時に古典設定で再試行しない。」
- 「CLI 証拠 JSON はブラウザー内だけで読み込む。サーバー送信や既定の永続保存をしない。」
- 「既存の未コミット・ステージ済みファイルを勝手に破棄・コミットしない。」
- 本番用の npm / Go 外部依存は追加しない。Playwright のみ開発用依存として、manifest 作成後に package manager で追加し lockfile を生成する。
- 書き込み、課金リソース作成、実機要求は許可済み環境に限定。CI の標準実行では Azure の認証情報を要求せず、公開デモにもアクセスしない。
- 各コミットは対象パスを列挙し、`Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>` と `Copilot-Session: 5b10e361-a00b-4973-8fcc-eb63420485d7` を trailer に付ける。初期ステージ済みファイルの独立コミットを実行する前に、その既存内容を含めてよいか確認する。

## Review Focus

1. HTTPS のリダイレクト先や HTTP URL に移動してしまう入力: 元の接続だけを記録し、HTTP URL と資格情報入り URL は送信前拒否する。Task 2 で固定。
2. ハイブリッド陽性対照も失敗する環境: 古典を拒否したとの結論を出さず、受信数で HTTP 送信前停止を確かめる。Task 3 で固定。
3. Authorization・Cookie・任意クエリー・HTML を含む入力: 秘密値を返さず、許可されたダミー値も安全に表示する。Task 1 / 5 で固定。
4. 別ホスト・別モード・巨大または改変された JSON: 照合不可または形式エラーとし、任意コード実行・通信・保存を起こさない。Task 4 / 5 で固定。
5. fetch の一般的失敗や内部区間への推測: 原因や PQC 状態を断定せず、日英とも保留・観測不能を維持する。Task 4 / 5 で固定。

---

## File Structure and Contracts

| パス | 責務 |
|---|---|
| `backend/app.mjs`, `backend/server.mjs` | テスト可能な request handler と起動処理 |
| `tests/backend.test.mjs` | 実 HTTP を使う応答・非反射・CORS テスト |
| `clients/go/main.go`, `probe.go`, `evidence.go` | CLI 入口、TLS 接続と採取、証拠モデル |
| `clients/go/main_test.go`, `probe_test.go`, `conformance_test.go` | CLI 互換、同一接続と異常系、実 TLS 対照 |
| `docs/contracts/evidence-v1.schema.json` | Go 出力とブラウザー読込の共通契約 |
| `site/index.html`, `simulator.html`, `assets/styles.css` | 静的入口とシミュレーター |
| `site/assets/{scenarios,evidence,i18n,simulator,diagram}.mjs` | 予測、証拠検査、日英文言、DOM とイベント、条件連動構成図 |
| `site/assets/topology-{ja,en}.svg` | README・構築・解説・FAQ で使う日英の構成図 |
| `site/{guide,scope,faq}.html` | 相互リンクする構築・解説・再現 FAQ、`?lang=ja|en` 対応 |
| `tests/site-model.test.mjs`, `tests/ui/simulator.spec.mjs` | 純粋関数とブラウザー操作のテスト |
| `tests/fixtures/evidence/*.json` | 明示的に架空とした UI / 読込用データ |
| `package.json`, `package-lock.json`, `playwright.config.mjs` | 開発用ブラウザー検証と統一コマンド |
| `scripts/{deploy-app,e2e}.sh` | 明示されたアプリへの配置と少数の実機チェック |
| `.github/workflows/{test,pages}.yml` | Azure 不要 CI と静的成果物公開 |
| `docs/results/` | 許可済み実機で実施した場合のみ、証拠と検証条件を保存 |

### 共通データ形式

アプリの `Inspection` は `schemaVersion: 1`, `requestId`, `receivedAt`（UTC ISO 8601）, `method`, `path`, `query: Record<string,string[]>`, `headers: Record<string,string>`, `instance`, `tlsObservation: "unavailable-at-worker"` を返す。requestId はサーバー生成 UUID。`x-demo-marker` は照合用のダミー値であり、リクエスト ID の代わりにしない。

`Evidence` は既存 Go 出力の `url`, `mode`, `ok`, `tlsVersion`, `group`, `httpStatus`, `error` を保持し、以下を追加する。未確立時の既存 optional フィールド省略も維持する。

```text
schemaVersion: 1
tool: {name: "appservice-pqc-client", version: string, goVersion: string}
time: string                                      # UTC ISO 8601
scenarioId: string                                # 下の 4 値、旧 CLI 利用時は ""
declaredConfig: {source: "user", minTlsVersion: "1.2" | "1.3" | "unknown"}
tls: {handshake: "succeeded" | "failed" | "not-started",
      version?: string, group?: string,
      certificateValidation: "passed" | "failed" | "not-observed"}
http: {requestState: "sent" | "not-sent" | "unknown", status?: number,
       inspection?: Inspection, responseValidation: "valid" | "invalid" | "not-received",
       error?: string}
failure?: {stage: "input" | "dns" | "connect" | "certificate" | "tls" | "http" | "response",
           message: string}
```

トップレベルの TLS / HTTP フィールドと nested 値が存在する場合は一致必須。`ok` は従来どおり HTTP 5xx 未満かつ only の要件充足を表し、本文が適合したという意味に変更しない。証拠の利用可否は `http.responseValidation` で判定する。証拠そのものは署名・認証済みデータではない。

内部 ID は `compatible-client`, `tls13-does-not-require-pqc`, `client-requires-pqc`, `worker-boundary`。UI は必ず対応する日英文言を表示する。IDs は安定したコマンド・データ連携のためだけに使う。

## Task 1: 観測用アプリ

**Files:** Create `backend/app.mjs`, `backend/server.mjs`, `tests/backend.test.mjs`.

**Interfaces:** `createApp({allowedOrigin = "", instance = "sample-worker"} = {}) -> http.RequestListener` を export。`server.mjs` は `PORT`（既定 8080）, `ALLOWED_ORIGIN`, `DEMO_INSTANCE_LABEL` を読み、`createApp` を使用する。Inspection は後続タスクが依存する応答契約。

- [ ] **Step 1: 失敗する HTTP テストを書く。** ephemeral port の `http.createServer(createApp(...))` を使い、GET `/api/inspect?scenario=compatible-client&marker=a&marker=b&token=secret` に `X-Demo-Marker: hello` を送る。

```javascript
assert.deepEqual(body.query.marker, ["a", "b"]);
assert.equal(body.headers["x-demo-marker"], "hello");
assert.equal(body.query.token, undefined);
assert.equal(body.tlsObservation, "unavailable-at-worker");
assert.match(body.requestId, /^[0-9a-f-]{36}$/);
assert.equal(JSON.stringify(body).includes("secret"), false);
```

- [ ] **Step 2: `node --test tests/backend.test.mjs` で未実装による失敗を確認する。**
- [ ] **Step 3: handler と起動処理を実装する。** `/healthz` は 200 `ok`、`/api/inspect` は JSON、その他 GET は同じ Inspection の HTML。HEAD は本文なし。OPTIONS は許可 origin のときだけ CORS ヘッダーを付与し、GET / HEAD と `x-demo-marker` を許可。その他のメソッドは説明付き JSON 405。任意 HTTP ヘッダー・クエリーを反射しない。
- [ ] **Step 4: 境界テストを加えて同じコマンドを通す。** spec §8 の許可項目だけ返すこと、Authorization / Cookie / x-forwarded-for / 未知の名前と環境値の非反射、許可値 `<img onerror=...>` の HTML escape、1 値 256 文字の切り詰め、重複 query 値順序、requestId の各応答での更新を確認。CORS は exact origin、credentials なし、default は無効、未知 origin は許可しない。`Cache-Control: no-store` を付ける。
- [ ] **Step 5: このタスクのパスだけをコミットする。** Message: `feat: add observable App Service sample app`.

## Task 2: 同一接続の TLS・HTTP 証拠を保存する CLI

**Files:** Modify `clients/go/main.go`; Create `clients/go/probe.go`, `clients/go/evidence.go`, `clients/go/main_test.go`, `clients/go/probe_test.go`, `docs/contracts/evidence-v1.schema.json`.

**Interfaces:** `probe(ctx context.Context, opts probeOptions) result` と `runCLI(args []string, out, errOut io.Writer) int`。`probeOptions` は `URL`, `Mode`, `ScenarioID`, `DeclaredMinTLS`, `Marker`（全 string）とテスト用 `RootCAs *x509.CertPool`。`result` は上記 Evidence。既存 `run(url, mode string) result` は互換 wrapper として残す。

- [ ] **Step 1: 失敗する Go テストを書く。** `httptest.NewUnstartedServer` を TLS 1.3 / X25519MLKEM768 で起動し、RootCAs にサーバー証明書を追加する。handler は契約に適合する固定 Inspection JSON を返す。

```go
r := probe(context.Background(), probeOptions{
    URL: srv.URL + "/api/inspect", Mode: "only", RootCAs: roots,
    ScenarioID: "compatible-client", DeclaredMinTLS: "1.3", Marker: "hello",
})
if r.Group != "X25519MLKEM768" || r.HTTP.Inspection.RequestID != "11111111-1111-4111-8111-111111111111" {
    t.Fatalf("TLS and response must describe one request: %+v", r)
}
```

- [ ] **Step 2: `(cd clients/go && go test ./... -run 'TestProbe|TestCLI')` が未実装で失敗することを確認する。**
- [ ] **Step 3: Probe と CLI を実装する。** `only` / `preferred` は最小 TLS 1.3 を保持。`classical` は TLS 1.3 + X25519 / P-256 のみ、`tls12` は MinVersion / MaxVersion とも TLS 1.2 の明示的比較モード。only は既存の handshake 後 group 検査を維持。redirect は `http.ErrUseLastResponse` で停止する。
- [ ] **Step 4: 証拠保存のフラグを追加する。** `-scenario <id>`（既定空）、`-declared-min-tls 1.2|1.3|unknown`（既定 unknown）、`-marker <value>`（既定 `pqc-demo`）、`-output <path>`（既定なし）。stdout は従来どおり 1 件の JSON。output 指定時は同じ JSON を 0600 / exclusive create で保存し、既存ファイルを黙って上書きしない。引数エラーは 2、接続・保存失敗は 1、従来の成功条件は 0。only / preferred の旧コマンドはそのまま動く。
- [ ] **Step 5: 送信状態と読込制限を固定する。** TLS 接続前失敗は not-sent、`httptrace.WroteRequest` が成功したら sent、部分書込など確実でなければ unknown。HTTP 本文は最大 64 KiB、JSON の `Content-Type` と Inspection の型を検査する。別接続で TLS を再測定しない。汎用 URL の HTML 応答は `ok` の旧仕様を保ちつつ responseValidation を invalid とする。
- [ ] **Step 6: 境界テストと schema を追加し、Go テストを通す。** HTTP / userinfo 入り URL の送信前拒否、証明書失敗、302 の非追跡、本文過大・非 JSON、timeout / DNS の区別、出力先衝突、旧引数と終了コードを確認。`go fmt ./...` と `go vet ./...` を実行する。schema は共通契約を JSON Schema draft 2020-12 で定義する。
- [ ] **Step 7: このタスクのパスだけをコミットする。** Message: `feat: capture correlated TLS and application evidence`.

## Task 3: HTTP 送信前停止を実 TLS で証明する

**Files:** Create `clients/go/conformance_test.go`; 必要な修正だけ `clients/go/probe.go` に反映。既存 `scripts/client-conformance.sh` と fake テストの契約は保持。

**Interfaces:** 前タスクの `probe` をそのまま利用。`startControlServer(t *testing.T, cfg *tls.Config) (url string, roots *x509.CertPool, requests *atomic.Int64)` をテスト内に定義し、外部プロセスを起動せず ephemeral port の TLS サーバーで HTTP 受信を数える。

- [ ] **Step 1: 対照テストを書く。** RSA 自己署名の localhost 証明書を Go 標準ライブラリで生成し、hybrid TLS 1.3、classical TLS 1.3、TLS 1.2 の 3 条件を起動する。

```text
TestOnlyControlMatrix:
  hybrid:    ok=true, requestState=sent, requests=1
  classical: ok=false, requestState=not-sent, requests=0
  tls12:     ok=false, requestState=not-sent, requests=0
TestClassicalControlIsReachable:
  classical mode -> classical server: ok=true, requests=1
TestFailedPositiveControlIsNotConformance:
  untrusted hybrid certificate -> certificate error, not a PQC rejection verdict
```

- [ ] **Step 2: `(cd clients/go && go test ./... -run 'TestOnlyControlMatrix|TestClassicalControlIsReachable|TestFailedPositiveControl')` を実行し、不備があれば原因を特定する。** 既存実装で通るケースをわざと壊さず、検査漏れが見つかった場合だけ最小修正する。
- [ ] **Step 3: `probe` に必要な修正を行い、同じコマンドと `go test -race ./...` を通す。** 0 件の受信確認はクライアントの申告だけに依存させない。テスト後のサーバーと接続は `t.Cleanup` で閉じる。
- [ ] **Step 4: このタスクのパスだけをコミットする。** Message: `test: prove hybrid-only clients stop before HTTP`.

## Task 4: 予測モデルと証拠の照合

**Files:** Create `site/assets/scenarios.mjs`, `site/assets/evidence.mjs`, `tests/site-model.test.mjs`, `tests/fixtures/evidence/synthetic-hybrid.json`, `tests/fixtures/evidence/synthetic-classical.json`, `tests/fixtures/evidence/synthetic-failure.json`.

**Interfaces:** `scenarios.mjs` は `predict(conditions) -> Prediction`、`evidence.mjs` は `parseEvidence(text) -> Evidence`（不適合は Error）、`compareEvidence(conditions, evidence) -> Comparison` を export。DOM と通信を持たない。

`conditions` は `{scenarioId, targetUrl, clientMode, minimumTLS, frontendHybrid, endToEndTLS}`。clientMode は only / preferred / classical / tls12、minimumTLS は 1.2 / 1.3 / unknown、frontendHybrid は available / unavailable / unknown、endToEndTLS は true / false / unknown。`Prediction` は `{connection: "accepted"|"rejected"|"conditional"|"unobservable", group: "hybrid"|"classical"|"unknown", rationaleKey: string}`。`Comparison` は `{status: "match"|"mismatch"|"inconclusive"|"not-comparable", rationaleKey: string}`。

- [ ] **Step 1: テーブル駆動の失敗テストを書く。** `base` は scenarioId `tls13-does-not-require-pqc`、targetUrl `https://demo.example/api/inspect?scenario=tls13-does-not-require-pqc`、clientMode classical、minimumTLS 1.3、frontendHybrid unknown、endToEndTLS true とする。classical fixture はこの条件の成功、differentHostEvidence は URL の host だけ `other.example` に変えた証拠。hybrid fixture は compatible-client / only の成功、failure fixture は handshake 前の到達性エラー。すべて `tool.version: "synthetic"` とし、実機証拠に転用しない。

```javascript
assert.equal(predict({...base, clientMode:"classical", minimumTLS:"1.3"}).group, "classical");
assert.equal(predict({...base, clientMode:"only", frontendHybrid:"unavailable"}).connection, "rejected");
assert.equal(predict({...base, clientMode:"preferred"}).connection, "conditional");
assert.equal(predict({...base, scenarioId:"worker-boundary"}).connection, "unobservable");
assert.equal(compareEvidence(base, differentHostEvidence).status, "not-comparable");
```

- [ ] **Step 2: `node --test tests/site-model.test.mjs` で未実装の失敗を確認する。**
- [ ] **Step 3: 予測を実装する。** TLS 1.2 + minimumTLS 1.3 は拒否、minimumTLS unknown は conditional。only + frontend available は hybrid、unavailable は拒否、unknown は conditional。classical TLS 1.3 は古典接続が仕様上可能。preferred は確定グループを予測しない。内部区間は E2E 設定や外部 TLS 結果によらず unobservable。
- [ ] **Step 4: 証拠検査と照合を実装する。** UTF-8 1 MiB 超、壊れた JSON、未知 schemaVersion、型違い、日時・URL 不正、nested と legacy の矛盾を拒否。URL は WHATWG URL で正規化するが host / path / query を無視して照合しない。scenarioId・mode・宣言された minimumTLS の不一致も not-comparable。frontendHybrid は予測の仮定であり実設定の証拠とは扱わない。
- [ ] **Step 5: 保留ケースをテストして同じコマンドを通す。** DNS / 到達性 / 証明書エラー、陽性対照のない拒否、アプリ応答の不適合は「ハイブリッド非対応」と認定しない。内部区間と preferred の不確定グループは一致で成功表示せず inconclusive。架空 fixture は実測済みの公開実績に使わない。
- [ ] **Step 6: このタスクのパスだけをコミットする。** Message: `feat: model PQC boundaries and compare imported evidence`.

## Task 5: 日英シミュレーターと公開アプリへの単発操作

**Files:** Create `site/{index,simulator}.html`, `site/assets/{styles.css,i18n.mjs,simulator.mjs,diagram.mjs}`, `site/assets/topology-ja.svg`, `site/assets/topology-en.svg`, `tests/ui/simulator.spec.mjs`, `package.json`, `package-lock.json`, `playwright.config.mjs`.

**Interfaces:** `i18n.mjs` は `translate(lang, key) -> string` と `scenarioLabel(lang, scenarioId) -> string`。`simulator.mjs` は Task 4 の export を使い、Task 1 の `/api/inspect` に GET する。Task 2 の flags とそのまま実行できるコマンドを生成する。

- [ ] **Step 1: 開発用 manifest を作り、Playwright を package manager で追加する。** `private: true`, `engines.node: ">=22"`、scripts は `test:unit: node --test tests/*.test.mjs`, `test:ui: playwright test`, `serve: python3 -m http.server 4173 --bind 127.0.0.1 --directory site`。`npm install --save-dev --save-exact @playwright/test` で lockfile を作り、`npx playwright install chromium`。本番依存は空。
- [ ] **Step 2: 失敗するブラウザーテストを書く。** ローカル静的サイトだけを起動し、app の応答は Playwright の route で Inspection を返す。日本語・英語のラベルに H / Test / 検証の接頭辞がなく、疑問文そのものが選択肢になっていること、テーマ変更で予測が変わることを確認。
- [ ] **Step 3: `npm run test:ui -- --project=chromium` で画面未実装による失敗を確認する。**
- [ ] **Step 4: 承認済みモックアップの順序で画面を作る。** 条件、区間図、予測、単発アプリ応答、CLI コマンドと JSON 読込、結論と限界を表示。全 UI 文言は両言語に揃え、`?lang=ja|en` で切替（既定 ja）。配色だけに依存せず、入力 label、キーボード操作、結果の aria-live を設ける。
- [ ] **Step 4a: 条件連動の構成図を実装する。** `diagram.mjs` の `renderTopology(container, conditions, lang)` は SVG DOM と textContent でクライアント → FE（TLS 終端）→ ワーカーを描く。選択モードに応じた外側接続の予測・別接続である内部区間・観測不能を表示する。日英の静的 SVG も作り、全説明ページ・README・設計書から参照する。UI テストで mode 変更と言語変更が図の説明にも反映されることを確認する。
- [ ] **Step 5: 単発送信と CLI 生成をつなぐ。** 画面の接続先入力は credentials / query / fragment / 任意 path のない HTTPS origin のみを受け付け、`/api/inspect?scenario=<id>` を作る。実行中は再送不可。`X-Demo-Marker: pqc-demo` を使い credentials は omit。公開デモと自分の URL を区別し、デモ URL 未設定なら未設定と表示する。CLI は同じ URL / scenario / marker / declared-min-tls を渡す。内部区間テーマでは外部 TLS で証明できないと示し、証明用コマンドを捏造しない。
- [ ] **Step 6: import と異常系を完成させ、UI / unit テストを通す。** `File.size` を先に確認し、`parseEvidence` と `compareEvidence` を呼ぶ。すべてのリクエスト値・証拠値は textContent で描画。悪意ある文字列、別ホスト JSON、巨大 JSON、失敗した fetch の原因保留、別のブラウザー要求との requestId 非混同、両言語の内部区間の観測不能をテスト。読込時に fetch / localStorage が使われないことも確認する。
- [ ] **Step 7: このタスクのパスだけをコミットする。** Message: `feat: publish bilingual PQC simulator workflow`.

## Task 6: 再現可能なデプロイ・文書・CI

**Files:** Modify `infra/main.bicep`, `README.md`, `docs/design.md`; Create `README_en.md`, `site/{guide,scope,faq}.html`, `scripts/{deploy-app,e2e}.sh`, `.github/workflows/{test,pages}.yml`, `tests/test-e2e.sh`. 文書専用テストは追加しない。

**Interfaces:** `deploy-app.sh --resource-group <rg> --app-name <name>` は既存リソースへの ZIP 配置だけを行う。`e2e.sh --url <https-origin> --output-dir <new-dir>` はローカル Go CLI と OpenSSL で実接続し、採取ファイルと summary JSON を保存。既存出力を上書きしない。

- [ ] **Step 1: e2e orchestrator の失敗テストを書く。** `GO` / `OPENSSL` を fake 実行ファイルに切替可能にし、classical の接続成功は PQC 必須化の反証であってエラーではないこと、only の非成立は原因未確定、TLS 1.2 制限不一致は要確認であること、公開 URL の自動既定値がないことを確認。`bash tests/test-e2e.sh` で未実装の失敗を確認する。
- [ ] **Step 2: Bicep と配置を実装する。** `allowedOrigin` parameter（既定空）から `ALLOWED_ORIGIN` を設定。startup は `node backend/server.mjs`。最小 TLS / SCM / HTTPS / FTP / E2E TLS は既存意図を保持。配置 ZIP は `backend/` だけを含め、ソース全体や開発用依存を含めない。mktemp で作成した名前付き作業領域だけを trap で削除する。subscription を黙って切り替えず、resource group を自動削除しない。
- [ ] **Step 3: e2e orchestrator を実装しテストを通す。** GO で only / preferred / classical を各 1 回実行し証拠を保存、OpenSSL の既存 verify を追加実行。結果の PASS / FAIL を「TLS ポリシーどおりか」と「仮説が正しいか」で混ぜない。前提不足は終了 2、実行・応答異常は 1、確認可能な手順が正常終了したら 0。ハイブリッド不成立を成功実証に読み替えない。実環境に一括アクセスするスイッチは付けない。
- [ ] **Step 4: 日英文書を各成果物と一緒に整合させる。** README は日英入口と目的、guide はローカル・Azure・CORS origin・CLI 前提・課金・削除、scope は鍵交換と証明書 / 内部区間の違い、faq は各テーマの仮説・手順・期待・結果・限界を扱う。既存 `docs/design.md` の「HTTP API を新設しない」を新構成に更新する。未実施は「未検証」と明記し、NSA 声明の本文が確認できなければ未確認の背景リンク以上の主張を追加しない。
- [ ] **Step 4a: 各入口で対象構成を図示する。** README の日英、guide / scope / faq、設計書に Task 5 の日英 SVG を適切な相対パスと alt で配置し、図中の条件と適用範囲をキャプションにする。シミュレーターへのリンクだけで図示の代わりにしない。
- [ ] **Step 5: Azure 不要 CI と Pages を追加する。** Ubuntu 上の Node 22、Go 1.25、Python 3 で unit / UI / Go / 既存 Bash・Python を実行。`go vet` と gofmt 差分をチェック。Pages は `site/` だけを artifact にし、必要な pages / id-token permission を公開 job に限定。push / PR テストは Azure secrets 不要。生成物へ実機の証拠を勝手に混入させない。
- [ ] **Step 6: 一度に関連チェックを実行する。** `npm run test:unit && npm run test:ui -- --project=chromium`、`(cd clients/go && go test -race ./... && go vet ./...)`、`bash tests/test-verify.sh && bash tests/test-conformance.sh && bash tests/test-e2e.sh && python3 tests/test_pq_client.py`。既存 conformance の timeout と /proc 前提のため、Bash 系の基準環境は Ubuntu CI とする。`az bicep build --file infra/main.bicep --stdout > /dev/null` と `bash -n scripts/deploy-app.sh scripts/e2e.sh` も実施する。
- [ ] **Step 7: このタスクのパスだけをコミットする。** Message: `feat: add reproducible deployment and bilingual lab guides`.

## Task 7: 許可された Azure 環境での実証と公開結果

**Files:** Create 実測した場合だけ `docs/results/<UTC-date>-<run-id>/{summary.md,*.json}`。必要なら同じ結果を反映する `site/faq.html` / 日英文書を修正。

**Interfaces:** Task 6 の deploy / e2e と、Task 5 の公開サイトを利用する。Azure 環境の値は実行時入力とし、ユーザーの subscription / 接続先を推測しない。

- [ ] **Step 1: 実行許可と接続先を確認する。** 既存 App Service を使うか新規作成するか、subscription / resource group / region / 公開 URL / CORS origin を確定する。許可がなければこのタスクは blocked とし、実機実証済みとは扱わない。
- [ ] **Step 2: 許可された構成を配置し、応答を確認する。** `/healthz`、HTML と JSON、マーカー往復、CORS の公開 origin を少数のリクエストで確かめる。configured minimum TLS / E2E TLS と取得元を記録する。
- [ ] **Step 3: `bash scripts/e2e.sh --url <authorized-origin> --output-dir <new-run-dir>` を実行する。** raw 証拠と summary を突き合わせる。hybrid 成功・非成立、classical TLS 1.3、TLS 1.2 制限をそれぞれ記録する。非成立の原因を憶測しない。
- [ ] **Step 4: 保存した JSON をシミュレーターに読み込み、予測と照合する。** 日英で同じ結論、接続先と時刻の表示、worker の鍵交換が観測不能のままであることを確認する。
- [ ] **Step 5: 公開してよい証拠のみ結果文書に残す。** hostname を伏せるなら同じ実行の証拠を一貫して伏せ、編集した旨を記す。tokens / IP / subscription ID / 個人情報を入れない。実施日・環境・期待・観測・結論・限界を日英で対応付ける。サイトの未検証表示を変更できるのは実際に確認した項目だけ。
- [ ] **Step 6: 実測結果と対応文書だけをコミットする。** Message: `docs: record authorized App Service PQC observations`. 一時サーバー、プロセス、指定した一時ファイルを片付ける。課金リソースの削除は許可された対象だけを案内・実施する。

## Dependency and Completion Notes

Task 1 → Task 2 → Task 3 と進め、確定した証拠契約を使って Task 4 → Task 5 を実装する。Task 6 はアプリ・CLI・サイトを統合し、Task 7 は許可済み実機で確認する。これは独立プロジェクトの寄せ集めではなく、同じリクエストと証拠を結び付ける 1 本の利用導線である。

各タスクのレビューでは共通契約・観測可能性・日英の意味の一致を重視する。完了時は「ローカル動作と CI が確認できた状態」と「Azure で実際に観測できた状態」を分けて報告し、blocked の実機作業を完了に数えない。
