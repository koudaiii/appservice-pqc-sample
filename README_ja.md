# App Service PQC Design Lab

[English](README.md) · [検証方法](site/simulator.html?lang=ja) · [構築ガイド](site/guide.html?lang=ja) · [仮説と再現手順](site/faq.html?lang=ja)

**PQC に対応することと、PQC を保証できることは違います。** App Service 直結の構成で、仕様に基づく予測、アプリの応答、同じ接続の TLS 証拠を比較するラボです。Front Door / Application Gateway は対象に含みません。

![クライアントから App Service フロントエンドへ TLS、ワーカーへは別接続](site/assets/topology-ja.svg)

図は仕様上の境界です。外側のハイブリッド鍵交換と内部の E2E TLS は別の条件です。`tests/fixtures/evidence/synthetic-*` は架空データです。

## 何がわかるか

| 問い | 設計上の判断 |
|---|---|
| ハイブリッド鍵交換を受け付けるか | App Service への TLS 1.3 接続で `X25519MLKEM768` が選ばれたことを確認します |
| 設定した最小 TLS が適用されるか | 最小 TLS 1.3 では TLS 1.2 が拒否されます。接続失敗だけでは拒否理由はわかりません |
| 最小 TLS 1.3 でも古典鍵交換で接続できるか | TLS 1.3 は古典鍵交換も許容します。最小 TLS / 暗号スイートの設定は PQC 必須化ではありません |

鍵交換・暗号スイート・証明書署名は別の要素です。HTTP 成功、TLS 1.3、転送ヘッダーだけでは PQC の証拠になりません。フロントエンド〜ワーカー間は別接続で、外部からの記録では判断できません。

## Azure での実測結果

2026年12月25日、西日本の Linux App Service（B1、最小 TLS 1.3）に直接接続しました。

| ツール | 実測結果 |
|---|---|
| OpenSSL | TLS 1.3 で `X25519MLKEM768` が選ばれ、証明書検証に成功 |
| curl | OpenSSL とは別の接続で `/api/inspect` が HTTP 200 を返した |
| Go CLI | TLS 1.3・`X25519MLKEM768`、証明書検証の成功、HTTP 200 と観測用アプリの応答を同じ接続で確認 |

結果は今回のフロントエンドへの接続に限ります。TLS 1.2 の拒否、古典鍵交換のみの TLS 1.3、ワーカーへの別接続はこの回の実測に含みません。

2026年12月28日、西日本の Linux B1 アプリに直接接続し、OpenSSL 4.1.0 でグループを1つずつ提示しました。`X25519MLKEM768` は3回とも TLS 1.3 で成立し、証明書検証にも成功しました。`SecP256r1MLKEM768` と `SecP384r1MLKEM1024` はそれぞれ3回とも `protocol_version` アラート（70）を受信しました。これは検証先での観測結果であり、App Service 全体の対応可否を示すものではありません。[実測結果と再現手順](https://koudaiii.com/appservice-pqc-sample/faq.html?lang=ja#azure-results)を参照してください。

## ローカルで試す

Node.js 22+、Python 3、Go 1.26+ を使用します。別ターミナルでそれぞれ起動します。

静的サイトとアプリの起動に npm パッケージは不要です。npm の開発依存はブラウザーテスト用 Playwright のみです。registry は個人の `~/.npmrc` 等の設定に従い、未設定なら npm 既定の公開 registry を使用します。リポジトリの `.npmrc` は lockfile に環境固有の取得先 URL を記録しない設定だけを行い、バージョンと integrity は保持します。社内 registry や認証設定は必須ではありません。

```bash
# 静的サイト: http://127.0.0.1:4173/
./script/server
```

別のポートを使う場合は `PORT=4174 ./script/server` を実行します。

```bash
# アプリ: http://127.0.0.1:8080/ と /api/inspect
node backend/server.mjs
```

ローカルアプリの HTTP は応答形式の確認専用です。実接続の検証には HTTPS と CLI を使います。検証方法ページは条件と期待結果の整理、コマンドの準備を行い、接続先への通信はしません。ページ内 JavaScript から鍵交換グループを指定・取得することはできません。

## App Service の受信 TLS を検証する

[LLM 向けの SKILL.md](.agents/skills/appservice-pqc/SKILL.md) には、検証コマンドと結果の読み方をまとめています。Copilot CLI と Codex は `.agents/skills/` から自動検出します。ほかの LLM でも Markdown をチャットに貼り付けて使えます。

所有または許可を得た、観測用アプリを配置済みの接続先だけを使用します。公開デモ URL の既定値はありません。

検証方法ページで接続先・App Service に設定した最小 TLS・接続方法を指定します。生成された OpenSSL コマンドで TLS 接続を、curl で HTTP 応答を別々に確認します。TLS 情報と HTTP 応答を同一接続の記録として保存する場合は、補足の Go CLI を使います。以下はハイブリッド鍵交換の確認例です。

```bash
run_dir=$(mktemp -d "/tmp/appservice-pqc-$(date +%Y%m%d-%H%M%S)-XXXXXX") &&
printf 'Output directory: %s\n' "$run_dir" &&
go -C clients/go run . \
  -url 'https://YOUR-APP.azurewebsites.net/api/inspect?scenario=compatible-client' \
  -mode only -scenario compatible-client -declared-min-tls 1.3 \
  -output "$run_dir/evidence.json"
```

`-declared-min-tls` は Azure 側の設定に合わせてください。このコマンドは Azure の設定を自動取得・変更しません。記録は実行ごとに `/tmp` の新しい日付・時刻付きディレクトリに保存されるため、リポジトリには入りません。

`-mode only` で `-group` を省略すると `X25519MLKEM768` を使います。`-group SecP256r1MLKEM768` または `-group SecP384r1MLKEM1024` を指定すると、そのグループだけを提示します。証拠の `requestedGroup` は指定したグループ、`tls.group` は実際に選ばれたグループです。

```bash
# az login 済みの現在のサブスクリプションにある唯一の専用ラボを使用
./scripts/e2e.sh

# グループを明示するか、Azure CLI を使わず許可済みの origin を指定
./scripts/e2e.sh --resource-group rg-appsvc-pqc
./scripts/e2e.sh --url https://YOUR-APP.azurewebsites.net --min-tls 1.3

# テキストではなく JSON だけを標準出力に表示
./scripts/e2e.sh -o json
```

E2E には Go 1.26+、OpenSSL 3.5+、curl、Python 3 が必要です。Azure の情報は読み取るだけで、構成を変更しません。接続先を省略すると、現在のサブスクリプションから `managed-by=appservice-pqc-sample` タグ付きのグループが1件の場合だけ選びます。候補が0件または複数なら `--resource-group`、グループ内に複数の Web アプリがあるなら `--app-name` を指定してください。Azure 経由では既定ホスト名と `minTlsVersion` を取得し、`--min-tls` で照合条件を上書きできます。URL 指定時は Azure CLI を使わず、既定の比較条件は TLS 1.3 です。

引数は環境変数 `PQC_URL`、`AZURE_SUBSCRIPTION_ID`、`AZURE_RESOURCE_GROUP`、`AZURE_WEBAPP_NAME`、`PQC_MIN_TLS`、`PQC_OUTPUT_DIR` より優先されます。Azure の接続先を引数で指定した場合は `PQC_URL` より優先されます。結果は標準出力に表示し、中間ファイルは実行後に削除します。生の記録を残す場合だけ、リポジトリ外の新規ディレクトリを `--output-dir` で指定してください。

OpenSSL は最小 TLS と3種類のハイブリッド群の単独提示を確認します。Go は単独提示に加えて優先・古典モードも試し、鍵交換と観測用アプリの HTTP 応答を同じ接続で記録します。curl は別接続でアプリ応答を検証し、鍵交換グループの判定には使いません。受信した `protocol_version` は相手認証前の観測であり、拒否の原因は断定できません。タイムアウトやローカル設定エラーなどは未確認のままです。

既定では UTC の開始時刻と OpenSSL のバージョンに続けて、接続先の見出しの下に TLS 確認を、別のセクションに HTTP 確認を表示します。`PASS` は期待どおり、`FAIL` は条件の不一致または確認不足、`INFO` は合否に影響しない観測、`SKIP` は未実施・対象外です。

出力例（一部抜粋）:

```text
== pq.example:443
  PASS  OpenSSL PQ hybrid (X25519MLKEM768)       TLSv1.3 / X25519MLKEM768
  PASS  OpenSSL server certificate               verify return code 0
  INFO  OpenSSL PQ hybrid (SecP256r1MLKEM768)    peer protocol_version alert (before ServerHello); certificate not reached
  PASS  TLS 1.2 policy                           default minimum TLS 1.3; TLS 1.2 rejected (peer protocol_version alert)
  PASS  Go preferred                             TLS 1.3 / X25519MLKEM768; certificate verified; HTTP 200 (inspector verified)

== HTTP observations (separate connection; TLS group not measured)
  PASS  curl /api/inspect                        HTTP 200 (inspector verified)

RESULT: PASS
```

最小 TLS の行は、Azure の設定に対する結果と、指定値で上書きした場合の結果を区別します。最終行は `RESULT: PASS` または `RESULT: FAIL (件数)` です。`-o json` を指定すると標準出力は JSON のみになり、警告は標準エラーに分けます。どちらの形式でも集計ファイルは作成しません。終了 0 は観測完了であり、すべてのグループが受け付けられたことを意味しません。1 は観測不足・実行時エラー、2 は引数や前提のエラーです。JSON の `tlsPolicyVerified` は実接続と有効な最小 TLS 条件を照合した結果で、Azure から取得した `azure.minTlsVersion` とは区別します。TLS 1.3 の古典接続成功は PQC 必須ではないことを示し、最小 TLS ポリシー失敗にはなりません。

## 配置・公開

[構築ガイド](site/guide.html?lang=ja)に Azure CLI、Bicep、アプリ ZIP 配置、課金と後片付けを記載しています。既存アプリへの ZIP 配置は内容を変更するため、専用のデモアプリを使用してください。検証方法ページと CLI に CORS 設定は不要です。

`az login` 済みを前提に、対象を明示して専用環境を作成・再配置します。**B1 以上の有料リソースを作成します。** リージョンのクォータと予算を先に確認してください。

```bash
./scripts/deploy --subscription YOUR-SUBSCRIPTION-ID \
  --resource-group rg-appsvc-pqc --location japanwest

./scripts/e2e.sh --subscription YOUR-SUBSCRIPTION-ID --resource-group rg-appsvc-pqc

# グループ内の全リソースを表示し、グループ名を入力した場合だけ削除
./scripts/cleanup --subscription YOUR-SUBSCRIPTION-ID \
  --resource-group rg-appsvc-pqc
```

`deploy` は Bicep 適用と backend の ZIP 配置を行い、接続 URL を表示します。最小 TLS / SCM 1.3、B1 が既定です。`--sku B1|S1|P0v3|P1v3` と `--name-prefix` を変更できます。同じ環境への再配置には同じ指定を使ってください。CORS を無効にする場合は `--allowed-origin` を省略します。

両スクリプトは既定 subscription を変更しません。作成したグループに `managed-by=appservice-pqc-sample` を付け、タグのない既存グループは変更・削除しません。タグは専用グループの識別用であり、アクセス制御ではありません。他のリソースを混在させないでください。`cleanup` はグループ全体を削除し、Azure がグループの不存在を返した場合だけ完了を表示します。E2E は削除を行わず、アプリを停止してもプランの課金は続きます。従来の手動作成環境はこのスクリプトでは管理しません。環境情報はファイルに保存しません。

CI は Azure 接続なしで動きます。Pages ワークフローは `main` への更新（PR のマージを含む）で自動起動し、`site/` だけを公開します。観測用アプリや実測の生ログ・JSON は公開しません。手動での再公開も可能です。リポジトリの Pages 設定には GitHub Actions を指定します。

## 構成と開発

| パス | 用途 |
|---|---|
| `site/` | 日本語・英語の検証方法、CLI コマンド生成、期待結果、構成図 |
| `backend/` | GET / HEAD の HTML・JSON 応答、`/healthz`、限定的な CORS |
| `clients/go/` | 同一接続の TLS とアプリ応答を記録する CLI |
| `script/` | ローカル起動・テスト、既存の配置・削除コマンド |
| `scripts/` | Azure 環境の作成・削除、証拠採取、OpenSSL プローブ、ローカル適合テスト |
| `clients/python/` | 既存の補助クライアント。Python 3.15+ / OpenSSL 3.5+ が必要。同一接続の v1 証拠は Go を使用 |
| `docs/` | [詳細設計](docs/design.md)、[証拠のスキーマ](docs/contracts/evidence-v1.schema.json) |

```bash
npm ci
npx playwright install chromium
./script/test
```

`script/test` は CI と同じ全チェックを実行し、エラーで停止します。依存パッケージは自動インストールしません。Node.js / npm、Python、Go、OpenSSL 3.5+、`timeout`、Azure CLI と Bicep が必要です。Azure CLI はテンプレートのローカルコンパイルにのみ使用し、ログインや Azure リソースへの接続は不要です。各 `script/` コマンドは作業ディレクトリに依存しません。

Bash 系の基準環境は Ubuntu（`timeout`、一部 `/proc` を使用）。ローカル TLS 適合テストは Azure なしで hybrid / classical / TLS 1.2 のサーバーに接続し、陽性対照を含めて fail-closed を確認します。

macOS の Bash 手順は GNU `timeout` 等が別途必要です。Windows の Bash 手順は WSL2 / Linux を使用してください。Windows 用 PowerShell 補助スクリプトは OS 全体のグループ順序を変更するため任意実行で、対応ビルドを公式資料で確認する必要があります。全 OS での動作を実証したものではありません。

PNG 図の再生成だけを行う場合は、別途 Matplotlib と日本語フォント（Noto Sans CJK JP / Hiragino Sans / YuGothic）が必要です。静的サイトの SVG 図の表示には不要です。

適合テストは終了コードだけでなくサーバー側の TLS 記録を確認します。古典 / TLS 1.2 の handshake が完了していれば、その後の HTTP エラーでも FAIL です。拒否を観測できない失敗は確認不能です。静的 RSA プローブも単なる切断・タイムアウトを拒否成功とみなしません。

アプリが返すのは UUID、時刻、メソッド、パス、許可されたダミークエリーとヘッダー、公開用インスタンスラベルです。Authorization / Cookie / API キー / クライアント IP / 内部環境変数は反射しません。URL・マーカーにも秘密を入れないでください。TLS 観測はその接続だけに限定され、他のフロントエンド・リージョン・内部区間を保証しません。

## 一次情報

- [Microsoft Learn: App Service TLS](https://learn.microsoft.com/en-us/azure/app-service/overview-tls)
- [App Service team: Post-quantum TLS](https://azure.github.io/AppService/2026/11/09/post-quantum-tls-app-service-azure-functions.html)
- [App Service team: Ignite 2026 Standup Recap（2026-12-10）](https://azure.github.io/AppService/2026/12/10/app-service-ignite-2026-standup-recap.html)
- [RFC 8446: TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446.html)（§4.1.3、§4.4.3–4.4.4）
- [Python: ssl](https://docs.python.org/3.15/library/ssl.html#ssl.SSLContext.set_groups)
- [OpenSSL: supported groups](https://docs.openssl.org/3.5/man3/SSL_CTX_set1_curves/)
- [Microsoft Learn: Windows supported groups](https://learn.microsoft.com/en-us/windows/win32/secauthn/tls-supported-groups-in-windows-11-24h2-and-later)

NSA 声明の本文は取得時に確認できていないため、その内容・期限・適用対象を本サンプルの根拠にはしていません。
