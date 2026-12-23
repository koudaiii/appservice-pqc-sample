export const scenarioIds = [
  "compatible-client", "tls13-does-not-require-pqc", "client-requires-pqc", "worker-boundary", "minimum-tls-version",
];

export function predict(conditions) {
  const { scenarioId, clientMode, minimumTLS, frontendHybrid } = conditions;
  const result = (connection, group, rationaleKey) => ({ connection, group, rationaleKey });
  if (!scenarioIds.includes(scenarioId) || !["only", "preferred", "classical", "tls12"].includes(clientMode)
    || !["1.2", "1.3", "unknown"].includes(minimumTLS)
    || !["available", "unavailable", "unknown"].includes(frontendHybrid)) {
    throw new TypeError("Invalid simulation conditions");
  }
  if (scenarioId === "worker-boundary") return result("unobservable", "unknown", "workerUnobservable");
  if (clientMode === "tls12") {
    if (minimumTLS === "1.3") return result("rejected", "unknown", "tls12Rejected");
    if (minimumTLS === "unknown") return result("conditional", "unknown", "minimumUnknown");
    return result("accepted", "classical", "tls12Allowed");
  }
  if (clientMode === "classical") return result("accepted", "classical", "classicalAllowed");
  if (clientMode === "preferred") return result("conditional", "unknown", "preferredConditional");
  if (frontendHybrid === "available") return result("accepted", "hybrid", "hybridAvailable");
  if (frontendHybrid === "unavailable") return result("rejected", "unknown", "hybridUnavailable");
  return result("conditional", "unknown", "hybridUnknown");
}
