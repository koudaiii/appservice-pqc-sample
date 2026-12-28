import { scenarioIds } from "./scenarios.mjs";

const quote = value => `'${value.replaceAll("'", "'\\''")}'`;
const evidenceSetup = `run_dir=$(mktemp -d "/tmp/appservice-pqc-$(date +%Y%m%d-%H%M%S)-XXXXXX") &&
printf 'Output directory: %s\\n' "$run_dir" &&`;
const inspectorURL = (origin, scenario) => {
  const target = new URL("/api/inspect", origin);
  target.searchParams.set("scenario", scenario);
  return target.href;
};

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
  const target = inspectorURL(url.origin, scenarioId);
  const hybridScenario = "compatible-client";
  const hybridTarget = inspectorURL(url.origin, hybridScenario);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const ip = url.hostname.startsWith("[") || /^\d+\.\d+\.\d+\.\d+$/.test(hostname);
  const identity = ip ? `-verify_ip ${quote(hostname)}`
    : `-servername ${quote(hostname)} \\\n  -verify_hostname ${quote(hostname)}`;
  const protocol = clientMode === "tls12" ? "-tls1_2" : "-tls1_3";
  const groups = clientMode === "only" ? "X25519MLKEM768"
    : clientMode === "classical" ? "X25519:prime256v1:secp384r1" : null;
  return {
    tls: `openssl s_client -connect ${quote(`${url.hostname}:${url.port || "443"}`)} ${identity} \\\n  -verify_return_error ${protocol}${groups ? ` \\\n  -groups ${quote(groups)}` : ""} </dev/null`,
    http: `${evidenceSetup}\ncurl --silent --show-error --max-time 20 \\\n  --output "$run_dir/observed.json" --write-out 'HTTP %{http_code}\\n' \\\n  ${quote(target)}`,
    go: `${evidenceSetup}\ngo -C clients/go run . -url ${quote(target)} -mode ${quote(clientMode)} \\\n  -scenario ${quote(scenarioId)} -declared-min-tls ${quote(minimumTLS)} \\\n  -marker 'pqc-demo' -output "$run_dir/evidence.json"`,
    goHybrid: `${evidenceSetup}
(
  probe_rc=0
  for group in SecP256r1MLKEM768 SecP384r1MLKEM1024; do
    go -C clients/go run . -url ${quote(hybridTarget)} -mode 'only' -group "$group" \\
      -scenario ${quote(hybridScenario)} -declared-min-tls ${quote(minimumTLS)} \\
      -marker 'pqc-demo' -output "$run_dir/$group.json" || probe_rc=1
  done
  exit "$probe_rc"
)`,
  };
}
