# App Service PQC ラボの現行設計

![クライアント、TLS 終端のフロントエンド、別接続のワーカー](../site/assets/topology-ja.svg)

## 検証範囲

対象は、所有または許可を得た Azure App Service のフロントエンドにクライアントが直接接続する区間。Front Door や Application Gateway が前段で TLS を終端する構成、フロントエンドからワーカーまでの鍵交換、証明書署名の PQ 化は対象外とする。

最小 TLS 1.3 とハイブリッド鍵交換の必須化は別の条件。TLS 1.3 は古典グループも使えるため、本ラボはサーバー側で全クライアントにハイブリッド鍵交換を強制せず、管理下のクライアントの `only` モードで接続ごとに確認する。

## 静的サイトと観測用アプリ

- `site/` の日英シミュレーターは選択した条件の予測と検証コマンドを表示する。Go CLI の証拠はブラウザー内で読み込み、外部へ送信・永続保存しない。Azure の構成は変更しない。
- `backend/` の Node.js 22 アプリは `GET /api/inspect` で UUID、UTC 受信時刻、メソッド、パス、許可したクエリ・ヘッダー、公開用ワーカー名を JSON で返す。`/healthz` はヘルスチェック、他の GET は HTML、HEAD は本文なし。CORS は設定した単一の origin に限り、未指定なら無効とする。
- クエリは `scenario` と `marker` のみ、各キーの先頭16値と値ごとの先頭256 UTF-16 コード単位を返す。ヘッダーも許可リストと長さ制限で絞り、認証情報・Cookie・クライアント IP・内部環境変数は返さない。
- ワーカーは元の TLS 鍵交換を観測できない。`tlsObservation` は常に `unavailable-at-worker` とし、転送ヘッダーや HTTP 200 から鍵交換グループを推定しない。

## クライアントと証拠

同一接続の TLS と HTTP は Go 1.26 以上の CLI で記録する。証明書とホスト名は常に検証し、HTTP リダイレクトは追跡しない。

| モード | 接続条件 |
|---|---|
| `only` | TLS 1.3 と単一のハイブリッドグループに限定。`-group` は `X25519MLKEM768`（既定）、`SecP256r1MLKEM768`、`SecP384r1MLKEM1024` のいずれか |
| `preferred` | 最小 TLS 1.3、ライブラリ既定のグループ |
| `classical` | 最小 TLS 1.3、`X25519` と `CurveP256` のみ |
| `tls12` | 比較用に TLS 1.2 に固定 |

`only` では証明書検証付きで指定グループが確立した場合のみ HTTP を送る。不一致・未成立時は送信せず、古典グループでは再試行しない。

証拠の構造は [JSON Schema](contracts/evidence-v1.schema.json) に定義する。`requestedGroup` は指定値、`tls.group` はネゴシエートした値、`declaredConfig.minTlsVersion` は利用者の申告値として区別する。`tls`、`http`、`failure` を段階別に評価し、`ok` だけで成功や PQC を判定しない。観測アプリのメソッド・パス・許可クエリは記録した GET の URL と照合する。

シミュレーターで扱うハイブリッドの予測は既定グループに限る。対象 URL・シナリオ・接続モード・申告した最小 TLS が一致し、証明書検証、HTTP 送信、HTTP 200、観測アプリの応答検証がそろった場合に予測と照合する。証拠は利用者が提供するデータであり、第三者認証ではない。

## 検証コマンドと判定

| コマンド | 判定の対象 |
|---|---|
| `scripts/verify-pqc.sh` | OpenSSL 3.5 以上で TLS と証明書を確認。`--json` は対象ホストごとに1行の JSON Lines |
| `scripts/client-conformance.sh` | Azure を使わず、ハイブリッドのみを受け付けるサーバーへの接続成功を陽性対照とし、古典 TLS 1.3 と TLS 1.2 の拒否を確認 |
| `scripts/e2e.sh` | OpenSSL と Go で3グループを個別に提示し、curl で別接続の観測用 HTTP 応答を確認 |

E2E は引数、環境変数、自動検出の順で対象を選ぶ。`--url` は許可済みの HTTPS オリジンを指定し、Azure CLI を使わない。Azure からの自動検出は選択したサブスクリプションで `managed-by=appservice-pqc-sample` を付けたグループが1件の場合に限る。対象アプリの既定ホスト名と `minTlsVersion` を読み取り、Azure の設定やリソースは変更しない。

最小 TLS 1.3 の判定では、Go で証明書検証付きの TLS 1.3 と観測アプリ応答を確認したうえで、TLS 1.2 の比較接続で相手から `protocol_version` を受信した場合だけ拒否を確認済みとする。最小 TLS 1.2 の判定では TLS 1.2 の接続成立を期待する。上書きした比較条件と Azure の設定値は区別する。タイムアウトやローカルエラーを相手の拒否とみなさず、相手認証前のアラートから原因や全フロントエンドの対応状況を断定しない。

### E2E の出力

- 既定では UTC の開始時刻、OpenSSL のバージョン、`== ホスト:443` の見出しに続けて TLS 確認を表示する。curl は別セクションに分け、鍵交換グループは判定しない。
- 各行は `PASS`（条件を満たす）、`FAIL`（不一致・確認不足）、`INFO`（合否に影響しない観測）、`SKIP`（未実施・対象外）のいずれか。古典 TLS 1.3 の成功や、比較用ハイブリッド群への `protocol_version` の受信だけでは失敗にしない。最終行は `RESULT: PASS` または `RESULT: FAIL (件数)`。
- `-o json` は標準出力に JSON を1件だけ出し、警告は標準エラーに分ける。`azure.minTlsVersion` は取得した設定値、`tlsPolicyVerified` は有効な比較条件と実接続との照合結果、`hybridGroups` は個別の提示結果。集計ファイルは作らず、生データは `--output-dir` または `PQC_OUTPUT_DIR` を指定した場合だけ残す。

## 配置と削除

[Bicep](../infra/main.bicep) の既定は Linux B1・Node.js 22、アプリと SCM の最小 TLS 1.3、HTTPS のみ、FTP/FTPS 無効、エンドツーエンド TLS 有効。フロントエンドからワーカーまでの暗号化を有効にしても、その区間の PQC を確認したことにはならない。

`script/deploy` は専用タグ付きのリソースグループに配置し、App Service には `backend/` のみを ZIP でデプロイする。`script/cleanup` はタグを確認し、削除対象を表示してグループ名の完全一致を要求する。明示的な削除後、Azure がグループの不存在を返した場合だけ完了とする。

実行手順は [README](../README_ja.md) と [構築ガイド](../site/guide.html) に記載する。
