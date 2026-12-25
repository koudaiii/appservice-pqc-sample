import { scenarioIds } from "./scenarios.mjs";

const quote = value => `'${value.replaceAll("'", "'\\''")}'`;
const evidenceSetup = `run_dir=$(mktemp -d "/tmp/appservice-pqc-$(date +%Y%m%d-%H%M%S)-XXXXXX") &&
printf 'Output directory: %s\\n' "$run_dir" &&`;

export function buildCommands({origin, scenarioId, clientMode, minimumTLS}) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new TypeError("Invalid HTTPS origin");
  }
  if (!scenarioIds.includes(scenarioId)
    || !["only", "preferred", "classical", "tls12"].includes(clientMode)
    || !["1.2", "1.3", "unknown"].includes(minimumTLS)) {
    throw new TypeError("Invalid verification conditions");
  }
  const target = new URL("/api/inspect", url.origin);
  target.searchParams.set("scenario", scenarioId);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const ip = url.hostname.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(hostname);
  const identity = ip ? `-verify_ip ${quote(hostname)}`
    : `-servername ${quote(hostname)} \\\n  -verify_hostname ${quote(hostname)}`;
  const protocol = clientMode === "tls12" ? "-tls1_2" : "-tls1_3";
  const groups = clientMode === "only" ? "X25519MLKEM768"
    : clientMode === "classical" ? "X25519:prime256v1:secp384r1" : null;
  return {
    tls: `openssl s_client -connect ${quote(`${url.hostname}:${url.port || "443"}`)} ${identity} \\\n  -verify_return_error ${protocol}${groups ? ` \\\n  -groups ${quote(groups)}` : ""} </dev/null`,
    http: `${evidenceSetup}\ncurl --silent --show-error --max-time 20 \\\n  --output "$run_dir/observed.json" --write-out 'HTTP %{http_code}\\n' \\\n  ${quote(target.href)}`,
    go: `${evidenceSetup}\ngo -C clients/go run . -url ${quote(target.href)} -mode ${quote(clientMode)} \\\n  -scenario ${quote(scenarioId)} -declared-min-tls ${quote(minimumTLS)} \\\n  -marker 'pqc-demo' -output "$run_dir/evidence.json"`,
  };
}
