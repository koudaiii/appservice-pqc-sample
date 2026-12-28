# 詳細設計書: App Service PQC Design Lab

![クライアント、TLS 終端のフロントエンド、別接続のワーカー](../site/assets/topology-ja.svg)

図は仕様上の対応範囲であり、Azure 実測ではない。以下の TLS クライアント設計に、静的な日英シミュレーターと公開可能な観測用アプリを組み合わせる。

## ラボの構成と観測境界

`site/` は選択した条件の期待結果と、TLS 確認用の OpenSSL、別接続の HTTP 確認用の curl コマンドを表示する。同一接続を記録する Go CLI は補足として掲載する。図は選択条件に追従するが Azure の設定は変更しない。`backend/` はリクエスト情報を返すだけで、元のクライアントの鍵交換は観測できない。Go CLI が証明書を検証した同一接続で TLS とアプリ応答を記録する。記録した JSON の TLS 情報と HTTP 応答を手元で確認する。

`GET /api/inspect` は `schemaVersion: 1`、UUID `requestId`、UTC `receivedAt`、`method`、`path`、許可された `query` / `headers`、公開用 `instance`、`tlsObservation: "unavailable-at-worker"` を返す。他の GET は HTML、HEAD は本文なし、`/healthz` はヘルスチェック、OPTIONS は限定的な CORS、その他は 405。Authorization / Cookie / API キー / クライアント IP / 内部環境変数は反射しない。ダミー値だけを使用する。

証拠 v1 は [JSON Schema](contracts/evidence-v1.schema.json) と Go / JavaScript の検証に従う。従来の `ok` は HTTP 5xx でないこと等を示す互換フィールドであり、観測アプリの妥当性や PQC 全体の証明ではない。新しい `tls` / `http` / `failure` で段階別に評価する。未知・失敗・条件違いは成功扱いにしない。証拠は編集可能な利用者提供データであり、第三者認証ではない。

アプリの method / path / 許可された query も CLI の GET URL と一致させる。query はアプリと同じ先頭 16 値・256 UTF-16 単位の制限で照合し、切れたサロゲートは Go の JSON 処理による置換を許容する。

構築・CORS・削除は[構築ガイド](../site/guide.html)、実測結果と仮説ごとの手順は[解説](../site/faq.html#azure-results)を参照。

## 1. 目的・概要

App Service はクライアント〜フロントエンド間で X25519MLKEM768 を自動でネゴシエートするが、サーバー側でハイブリッドを必須にする設定はない。本設計は、**自社が管理するクライアントの側で X25519MLKEM768 だけを提示させる** ことで、App Service の構成を変えずに「この経路の通信は必ずハイブリッド鍵交換で保護される」状態を作る。

| 項目 | 内容 |
|---|---|
| 守る対象 | 管理下のクライアント → App Service フロントエンドのインターネット区間 (HNDL の主な対象) |
| 方式 | クライアントは X25519MLKEM768 のみを提示し、確立後に鍵交換を検査してからリクエストを送る (fail closed) |
| サーバー側の設定 | 最小 TLS 1.3 (アプリ・SCM)、HTTPS のみ、FTP 無効、エンドツーエンド TLS |
| 範囲外 | サーバー側での非対応クライアントの拒否、フロントエンド〜ワーカー間、証明書署名の PQ 化 |
| 検証 | ローカル適合、同一接続のアプリ・TLS 証拠、OpenSSL プローブ。2026年12月25日に西日本の Linux B1 で Go CLI が TLS 1.3・`X25519MLKEM768` と HTTP 200 を同一接続で記録 |

2026年12月28日、西日本の Linux B1（最小 TLS 1.3）の既定ホスト名に OpenSSL 4.1.0 で直接接続し、1接続につき1グループを提示した。`X25519MLKEM768` は3回とも TLS 1.3 と証明書検証が成功した。`SecP256r1MLKEM768` と `SecP384r1MLKEM1024` は各3回で接続が成立せず、相手の `protocol_version` アラート（70）を受信した。対照の TLS 1.3 は成立しており、このアラートだけでは失敗原因やプラットフォーム全体の対応可否はわからない。

前提となる一次情報: App Service チームブログ (2026-11-09)、Microsoft Learn「What is TLS/SSL in Azure App Service?」。

- [App Service team: Ignite 2026 Standup Recap (2026-12-10)](https://azure.github.io/AppService/2026/12/10/app-service-ignite-2026-standup-recap.html)

## 2. システムアーキテクチャ

```
 [管理下クライアント]                     [Azure App Service (public Azure)]
 +---------------------------+          +--------------------------------+      +-----------------+
 | Go / Python / OpenSSL app |  TLS 1.3 | Front end                      | E2E  | Worker          |
 |  groups = X25519MLKEM768  | -------> |  TLS 終端                       | TLS  |  アプリ          |
 |  post-handshake check     |  hybrid  |  X25519MLKEM768 を自動選択      | ---> |  (TLS 情報は     |
 +---------------------------+          |  minTlsVersion = 1.3           | 古典 |   参照できない)  |
                                        |  app / scm / custom domains    |      +-----------------+
 [Windows クライアント]                  +--------------------------------+
 +---------------------------+                 ^
 | Schannel                  | ----------------+  Enable-TlsEccCurve X25519_MLKEM768 -Position 0
 |  (OS 設定で有効化)         |                    (必須化はアプリ側の検査で行う)
 +---------------------------+

 [監視]  verify-pqc.sh --json (cron / CI) --> pqc-probe.jsonl --> ログ基盤でアラート

 [実験 1] client-conformance.sh (ローカル、Azure 不要)
 +---------------------------+   https://localhost:<port>/   +-----------------------------------------+
 | 試すクライアント           | ----------------------------> | s_server hybrid    TLS 1.3 / X25519MLKEM768 |
 |  --client '<cmd {url}>'   | ----------------------------> | s_server classical TLS 1.3 / X25519, P-256  |
 |  SSL_CERT_FILE=自己署名    | ----------------------------> | s_server tls12     TLS 1.2 / ECDHE,DHE,RSA  |
 +---------------------------+   終了コードと TLS 記録で判定   +-----------------------------------------+
```

ワーカー側のアプリには TLS の鍵交換情報が渡らないため、**サーバー側で接続ごとの鍵交換を記録・判定することはできない**。判定はクライアント側と外部プローブで行う。

## 3. データモデル / スキーマ定義

### 3.1 クライアントの結果 (clients/go, clients/python の標準出力)

```json
{
  "url": "https://<app>.azurewebsites.net/",
  "mode": "only",
  "ok": true,
  "tlsVersion": "TLS 1.3",
  "group": "X25519MLKEM768",
  "httpStatus": 200,
  "error": "..."
}
```

| フィールド | 型 | 説明 |
|---|---|---|
| `mode` | `"only"` \| `"preferred"` | `only` = ハイブリッドのみ提示 / `preferred` = ライブラリ既定 (比較用) |
| `ok` | bool | `only` ではハイブリッドで確立し、かつ HTTP 5xx でない場合のみ true |
| `tlsVersion` | string | Go は `TLS 1.3`、Python は `TLSv1.3` |
| `group` | string | 確立した鍵交換グループ。失敗時は省略 |
| `error` | string | 失敗理由。ハイブリッド以外での確立は `negotiated key exchange is not X25519MLKEM768` / `鍵交換が X25519MLKEM768 ではありません` |

### 3.2 プローブ結果 (verify-pqc.sh --json、1 行 1 ホストの JSON Lines)

```json
{"time":"2026-12-05T16:00:00Z","host":"<app>.azurewebsites.net","port":443,"status":"PASS",
 "checks":[{"check":"PQ hybrid (X25519MLKEM768)","result":"PASS","detail":"TLSv1.3 / X25519MLKEM768"},
           {"check":"server certificate","result":"PASS","detail":"verify return code 0"},
           {"check":"classical groups only (TLS 1.3)","result":"INFO","detail":"TLSv1.3 / X25519 (certificate verified)","observation":"accepted"},
           {"check":"TLS 1.2 rejected","result":"PASS","detail":"peer protocol_version alert (相手認証前の観測)"},
           {"check":"downgrade sentinel (TLS 1.2)","result":"SKIP","detail":"TLS 1.2 が確立していないため対象外"}]}
```

`status` は `checks` に FAIL が 1 つでもあれば `FAIL`。INFO と SKIP は判定に含めない。

最小 TLS 1.3 の確認では、受信した `protocol_version` alert を観測した場合だけ TLS 1.2 拒否を PASS にする。ローカル暗号設定エラー、タイムアウト、その他の handshake failure は未確認として FAIL にする。alert は相手認証前であり、Azure の設定取得や全フロントエンドの保証ではない。

`e2e.sh` は URL 指定がなければ Azure CLI で対象 Web アプリを読み取る。引数、環境変数、自動検出の順で選び、グループの自動検出は現在のサブスクリプションで `managed-by=appservice-pqc-sample` が付いた1件に限定する。

既定の標準出力では、`== ホスト:443` の下に OpenSSL と Go の確認を並べ、curl の HTTP 確認は別セクションに表示する。各行は `PASS`（条件を満たす）、`FAIL`（不一致・確認不足）、`INFO`（合否に影響しない観測）、`SKIP`（未実施・対象外）のいずれかで始まり、最後に `RESULT: PASS` または `RESULT: FAIL (件数)` を表示する。

`-o json` を選んだときだけ標準出力に JSON を1件出力する。`azure.minTlsVersion` はコントロールプレーンの取得値、`tlsPolicyVerified` は有効な比較条件と実接続との照合結果。`hybridGroups` には OpenSSL と Go が単独提示したグループごとの観測を並べる。証明書検証付きの成立と、HTTP を送信していない受信 `protocol_version` の観測とを区別する。curl は別接続の HTTP 観測であり、鍵交換の根拠にはしない。

| check | result | 条件 |
|---|---|---|
| `downgrade sentinel (TLS 1.2)` | PASS | TLS 1.2 の ServerHello.random 末尾 8 バイト = `444f574e47524401` |
| | FAIL | 末尾が別の値 (目印なし)、または ServerHello を読み取れない |
| | SKIP | TLS 1.2 が確立せず、ServerHello の目印を観測できない（原因を断定しない） |
| `TLS 1.2 static RSA kx` | PASS | `-cipher kRSA` で受信した fatal `handshake_failure` / `protocol_version` alert (相手認証前の観測) |
| | FAIL | 切断・タイムアウト・設定エラー等で拒否を確認できない |
| | INFO | 静的 RSA で確立した、またはローカルの OpenSSL が静的 RSA を提示できない |

### 3.3 クライアント適合テストのテストサーバー (client-conformance.sh)

| 名前 | ポート | `openssl s_server` のオプション | 対象クライアントに期待する結果 |
|---|---|---|---|
| hybrid | `--port-base` + 0 | `-tls1_3 -groups X25519MLKEM768` | 接続できる (陽性対照) |
| classical | `--port-base` + 1 | `-tls1_3 -groups X25519:P-256` | 拒否する |
| tls12 | `--port-base` + 2 | `-tls1_2 -cipher 'ECDHE:DHE:kRSA'` | 拒否する |

証明書は実行ごとに作る RSA 2048 の自己署名証明書 (SAN: `localhost`, `127.0.0.1`)。RSA にするのは、tls12 で静的 RSA 鍵交換も受け付けるため。DHE と静的 RSA は鍵交換グループを使わないので、グループだけを絞って最小 TLS を 1.3 にしていないクライアントは tls12 に接続してしまう。

### 3.4 App Service の設定 (infra/main.bicep)

| プロパティ | 値 | 備考 |
|---|---|---|
| `siteConfig.minTlsVersion` | `'1.3'` | 許容値 `1.0`〜`1.3` |
| `siteConfig.scmMinTlsVersion` | `'1.3'` | SCM も同じ対象範囲のため揃える |
| `httpsOnly` | `true` | |
| `siteConfig.ftpsState` | `'Disabled'` | |
| `endToEndEncryptionEnabled` | `true` | Basic 以上 |

ハイブリッド鍵交換を有効化・必須化するプロパティは存在しない。

## 4. インターフェース仕様

HTTP API は上記の観測用アプリ。CLI はその接続の TLS 証拠を採取する。Go 1.26 以上の CLI の追加モードは `classical` / `tls12`、追加フラグは `-scenario` / `-declared-min-tls` / `-marker` / `-output`（新規ファイル限定）。`declared-min-tls` は利用者の申告であり Azure 設定の取得ではない。`-mode only` では `-group` で `X25519MLKEM768`（既定）、`SecP256r1MLKEM768`、`SecP384r1MLKEM1024` のいずれか1つに限定できる。指定値は `requestedGroup` に記録し、実際の選択を示す `tls.group` とは区別する。

| コマンド | 引数 | 終了コード |
|---|---|---|
| `go -C clients/go run .` | `-url <https URL>` `-mode only\|preferred\|classical\|tls12`、`-group <group>` は `only` のみ | 0 成功 / 1 接続失敗・HTTP エラー / 2 引数エラー（CLI 本体の終了コード） |
| `python3 clients/python/pq_client.py` | `<https URL>` `--mode only\|preferred` | 0 成功 / 1 同上 / 2 Python 3.15 未満・OpenSSL 3.5 未満・引数エラー |
| `scripts/verify-pqc.sh` | `--host <fqdn>`(複数可) `--min-tls 1.2\|1.3` `--port` `--json` | 0 全 PASS / 1 FAIL あり / 2 OpenSSL 3.5 未満・引数エラー |
| `scripts/client-conformance.sh` | `--client '<{url} を含むコマンド>'` `--port-base <port>` `--verbose` | 0 全 PASS / 1 FAIL または確認不能 / 2 OpenSSL 3.5 未満・引数エラー・証明書作成失敗・ポート使用中・テストサーバー起動失敗 |

### TLS 上の振る舞い (クライアント `only` モード)

| 項目 | 値 |
|---|---|
| ClientHello `supported_versions` | TLS 1.3 のみ |
| `supported_groups` | 指定グループのみ（既定は X25519MLKEM768、0x11EC） |
| `key_share` | 指定したグループの鍵共有値をライブラリが生成する |
| サーバーが選べない場合 | ハンドシェイクは成立しない。アラートは接続先によって異なり、古典での再接続はしない |

## 5. 処理フロー

### 5.1 クライアント (only モード、既定グループの例)

```
start
  |
  v
[TLS 1.3 + X25519MLKEM768 のみで ClientHello] --(handshake 失敗)--> [error を出力, exit 1]  ※再試行しない
  |
  v
[ConnectionState / group() を検査]
  |-- group != X25519MLKEM768 --> [接続を閉じる, error 出力, exit 1]   ※多重防御 (FIPS モード等で設定が無視された場合)
  v
[HTTP リクエスト送信] --(5xx / 通信エラー)--> [exit 1]
  |
  v
[結果 JSON を出力, exit 0]
```

### 5.2 ハンドシェイク (シーケンス)

```
Client                                        App Service front end
  | ClientHello                                   |
  |  supported_groups: X25519MLKEM768             |
  |  key_share: X25519MLKEM768           ------> |
  |                                               |  ハイブリッド対応のフロントエンド: 選択
  | <------ ServerHello key_share                |
  | <------ {EncryptedExtensions, Certificate,    |
  |          CertificateVerify, Finished}         |  CertificateVerify = transcript 全体への署名
  | {Finished} ---------------------------------> |  Finished = transcript 全体への MAC
  | [検査: group == X25519MLKEM768] → HTTP 送信     |
  |                                               |
  |   (未展開のフロントエンドの場合)                  |
  | <------ alert handshake_failure               |  → クライアントは exit 1。古典では送らない
```

ClientHello を経路上で書き換えると、双方の transcript が食い違い CertificateVerify / Finished の検証で中断する ([RFC 8446 §4.4.3–4.4.4](https://www.rfc-editor.org/rfc/rfc8446.html#section-4.4.3))。

### 5.3 クライアント適合テスト (client-conformance.sh)

```
start
  |
  v
[引数・{url}・OpenSSL 3.5 以上を確認] --NG--> exit 2
  |
  v
[自己署名証明書を作成] --NG--> exit 2
  |
  v
[hybrid / classical / tls12 を起動] --(ポート使用中 / 10 秒以内に ACCEPT が出ない)--> exit 2
  |
  v
[クライアントを hybrid に向ける] --接続できない--> FAIL (陽性対照の失敗)
  |
  v
[classical, tls12 に順に向ける]
  |-- 終了 0、または受信 Finished を観測 --> FAIL (後続 HTTP エラーでも同じ)
  |-- ClientHello 後の送信 fatal alert + 陽性対照成功 --> PASS (handshake 拒否の観測)
  |-- 上記以外 ----------------------------> INFO (確認不能)
  v
[テストサーバーを止め、作業ディレクトリを削除 (trap EXIT)] -> FAIL / INFO があれば exit 1、なければ exit 0
```

### 5.4 ダウングレードの目印の確認 (verify-pqc.sh)

```
[openssl s_client -tls1_2 -msg]
  |-- handshake 失敗 --> 目印は SKIP。受信 protocol_version alert 以外の失敗では最小 TLS を確認済みにしない
  v
[-msg の最初の ServerHello の 16 進ダンプを読む: バイト 6-37 = random]
  |-- 読めない ----------------------> FAIL
  |-- random[24..31] != DOWNGRD 01 --> FAIL (目印なし)
  v
PASS
  |
  v
[openssl s_client -tls1_2 -cipher kRSA -msg]
  |-- 明示的な peer fatal alert --> PASS (この接続の拒否。署名保護の証明ではない)
  |-- その他の失敗 ------------> FAIL (確認不能)
  |-- 成功 --------------------> INFO
```

TLS 1.3 に対応したサーバーは TLS 1.2 で応答するとき random の末尾 8 バイトを `44 4F 57 4E 47 52 44 01` にし、TLS 1.3 クライアントはこれを検査して一致したら中断する ([RFC 8446 §4.1.3](https://www.rfc-editor.org/rfc/rfc8446.html#section-4.1.3))。同節の追加保護は ephemeral 暗号スイートが前提で、静的 RSA には適用されない。プローブの拒否結果から別の接続の署名保護を推定しない。

### 5.5 監視

```
cron / CI (5 分ごとなど)
  -> verify-pqc.sh --json --host <app> --host <app>.scm ... >> pqc-probe.jsonl
  -> ログ基盤へ取り込み
  -> status == "FAIL" が連続 N 回でアラート (展開中は単発の FAIL がありうる)
```

## 6. エラーハンドリング・セキュリティ設計

### 6.1 異常系

| 事象 | 検知箇所 | 挙動 | 運用上の対処 |
|---|---|---|---|
| 接続先フロントエンドが未展開 | クライアントの handshake | handshake_failure → exit 1 | 段階展開中は起こりうる。リトライ間隔を空けて同じ設定で再試行 (古典では再試行しない)。業務上止められない経路は `preferred` で運用し、プローブで展開完了を確認してから `only` に切り替える |
| TLS インスペクションのプロキシが非対応 | クライアントの handshake | 失敗 → exit 1 | プロキシのバイパス対象にする、またはプロキシの対応を確認 |
| 大きい ClientHello を扱えない機器 | クライアントの handshake / タイムアウト | 失敗 → exit 1 | 経路上の FW / LB の対応を確認 |
| ライブラリ設定が黙って無視された (FIPS モードなど) | 接続後の group 検査 | 接続を閉じて exit 1 | 実行環境の暗号ポリシーを確認 |
| Python 3.14 以前 / OpenSSL 3.4 以前 | 起動時チェック | exit 2 | ランタイム更新、または Go クライアントを使用 |
| 証明書検証エラー | handshake | 失敗 → exit 1 | 検証を無効化しない |
| 最小 TLS が 1.2 のまま | verify-pqc.sh | `TLS 1.2 rejected` FAIL | `minTlsVersion` と `scmMinTlsVersion` を 1.3 に |
| クライアントの最小 TLS が 1.2 のまま | client-conformance.sh | tls12 FAIL | `--tlsv1.3` / `MinVersion` / `minimum_version` / `MinProtocol` を 1.3 に |
| クライアントが古典を提示、または古典で再試行 | client-conformance.sh | classical FAIL | グループを X25519MLKEM768 だけにし、再試行を外す |
| テスト用証明書を読めない (macOS の Go など) | client-conformance.sh | hybrid FAIL、他は INFO | Linux / コンテナで実行。`--verbose` で確認 |
| テストサーバーのポートが使用中 | client-conformance.sh | exit 2 | `--port-base` を変える |
| サーバーが目印を返さない | verify-pqc.sh | `downgrade sentinel` FAIL | クライアント側の最小 TLS 1.3 を必須にする |
| サーバーが TLS 1.2 の静的 RSA を受け付ける | verify-pqc.sh | `TLS 1.2 static RSA kx` INFO | 最小 TLS を 1.3 にするか、クライアント側の最小 TLS 1.3 で TLS 1.2 を使わせない |

### 6.2 セキュリティ上の判断

- **fail closed**: `only` モードは、ハイブリッドで確立できなければ HTTP リクエストを 1 バイトも送らない
- **古典で再試行しない**: 失敗時の古典再試行は、攻撃者に最初の試行を失敗させるだけでダウングレードを許す
- **クライアントでも最小 TLS 1.3 を指定する**: グループの制限だけを TLS バージョン制限の代わりにしない。TLS 1.2 の静的 RSA は supported groups による制限ではない。ローカル適合テストに TLS 1.2 の比較対象を含める
- **適合テストに陽性対照を置く**: hybrid に接続できないクライアントは、他のサーバーも「拒否」する。拒否が必須設定によるものか、単なる接続失敗かを区別するため、hybrid の成功を前提に判定する
- **初回からハイブリッドの key_share を送る**: key_share に古典しか載せないと、サーバーが HelloRetryRequest を返さない限り古典で確立する。App Service の挙動は公開情報で確認できないため、クライアント側で key_share をハイブリッドに限定する
- **キャッシュされた予測に依存しない**: 接続ごとの確立した鍵交換を確認し、使用するランタイム・TLS ライブラリの公式セキュリティ情報を確認する。本サンプルは rustls を使用しない
- **証明書検証は常に有効**: ダウングレード検知は CertificateVerify の署名に依存するため、検証を無効化すると前提が崩れる
- **Windows で古典グループを OS 全体から外さない**: 影響範囲が OS 全体に及ぶため。必須化はアプリ側の検査で行う
- **範囲の明示**: フロントエンド〜ワーカー間と証明書署名は PQ 化されない。要件定義で合意しておく
