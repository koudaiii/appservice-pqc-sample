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

Node.js 22+、Python 3、Go 1.25+ を使用します。別ターミナルでそれぞれ起動します。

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

[LLM 向けの SKILL.md](skills/appservice-pqc/SKILL.md) には、検証コマンドと結果の読み方をまとめています。Agent Skills 対応ツールで読み込むか、一般的な LLM のチャットに Markdown を貼り付けて使えます。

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

```bash
# Go と OpenSSL 3.5+ が必要。App Service への複数の TLS 接続を比較
run_dir=$(mktemp -d "/tmp/appservice-pqc-$(date +%Y%m%d-%H%M%S)-XXXXXX") &&
bash scripts/e2e.sh --url https://YOUR-APP.azurewebsites.net \
  --min-tls 1.3 --output-dir "$run_dir/evidence"
```

実行ごとに新しい保存先に JSON・標準出力・エラー・`summary.json` を保存します。長期保存が必要な記録は、リポジトリ外の永続的な場所へ移してください。終了 0 は手順の観測が揃ったこと、1 は不足・実行異常、2 は前提不足です。古典 TLS 1.3 の成功は PQC 必須化の反証であり、TLS ポリシー違反ではありません。単なる失敗を意図的な拒否と解釈しません。

最小 TLS 1.3 の拒否確認は受信した `protocol_version` alert を必要とし、ローカル設定エラーやタイムアウトは保留します。alert 自体は相手認証前の観測です。`tlsPolicyVerified` は申告した条件との照合であり、Azure 設定の取得・認証ではありません。

## 配置・公開

[構築ガイド](site/guide.html?lang=ja)に Azure CLI、Bicep、アプリ ZIP 配置、課金と後片付けを記載しています。既存アプリへの ZIP 配置は内容を変更するため、専用のデモアプリを使用してください。検証方法ページと CLI に CORS 設定は不要です。

`az login` 済みを前提に、対象を明示して専用環境を作成・再配置します。**B1 以上の有料リソースを作成します。** リージョンのクォータと予算を先に確認してください。

```bash
./scripts/deploy --subscription YOUR-SUBSCRIPTION-ID \
  --resource-group rg-appsvc-pqc --location japanwest

# deploy が表示した App の URL に置き換えて実測（Go 1.25+、OpenSSL 3.5+）
run_dir=$(mktemp -d "/tmp/appservice-pqc-$(date +%Y%m%d-%H%M%S)-XXXXXX") &&
bash scripts/e2e.sh --url https://YOUR-APP-HOST \
  --min-tls 1.3 --output-dir "$run_dir/evidence"

# グループ内の全リソースを表示し、グループ名を入力した場合だけ削除
./scripts/cleanup --subscription YOUR-SUBSCRIPTION-ID \
  --resource-group rg-appsvc-pqc
```

`deploy` は Bicep 適用と backend の ZIP 配置を行い、接続 URL を表示します。最小 TLS / SCM 1.3、B1 が既定です。`--sku B1|S1|P0v3|P1v3` と `--name-prefix` を変更できます。同じ環境への再配置には同じ指定を使ってください。CORS を無効にする場合は `--allowed-origin` を省略します。

両スクリプトは既定 subscription を変更しません。作成したグループに `managed-by=appservice-pqc-sample` を付け、タグのない既存グループは変更・削除しません。タグは専用グループの識別用であり、アクセス制御ではありません。他のリソースを混在させないでください。`cleanup` はグループ全体を削除します。失敗時の自動削除はなく、アプリを停止してもプランの課金は続きます。従来の手動作成環境はこのスクリプトでは管理しません。環境情報はファイルに保存しません。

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
