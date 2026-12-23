import { predict } from "./scenarios.mjs";
import { translate } from "./i18n.mjs";

const namespace = "http://www.w3.org/2000/svg";
export function renderTopology(container, conditions, lang) {
  const t = key => translate(lang, key);
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("viewBox", "0 0 980 185");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-labelledby", "topology-title topology-description");
  function node(name, attributes, text, parent = svg) {
    const element = document.createElementNS(namespace, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (text !== undefined) element.textContent = text;
    parent.append(element);
    return element;
  }
  const external = predict({...conditions, scenarioId: "compatible-client"});
  const rejected = external.connection === "rejected";
  const description = `${t("clientNode")} → ${t("frontendNode")} (${t("termination")}) → ${t("workerNode")}. ${t("measurementScope")}`;
  node("title", {id: "topology-title"}, t("diagramPrediction"));
  node("desc", {id: "topology-description"}, rejected
    ? `${description} ${t("rejected")}: ${t("requestNotSent")}.`
    : description);
  const group = external.group === "hybrid" ? "TLS 1.3 / X25519MLKEM768"
    : external.group === "classical" ? conditions.clientMode === "tls12" ? "TLS 1.2 / classical" : "TLS 1.3 / X25519, P-256"
      : t(external.connection);
  node("rect", {x: 4, y: 30, width: 972, height: 140, rx: 12, fill: "#f6f9fc", stroke: "#d3dfe9"});
  for (const [x, width, title, detail] of [
    [20, 200, t("clientNode"), t(conditions.clientMode)],
    [370, 240, t("frontendNode"), t("termination")],
    [760, 200, t("workerNode"), t(rejected ? "requestNotSent" : "workerResponse")],
  ]) {
    node("rect", {x, y: 70, width, height: 80, rx: 9, fill: "white", stroke: "#7b98ae"});
    node("text", {x: x + width / 2, y: 101, "text-anchor": "middle", class: "node-title"}, title);
    node("text", {x: x + width / 2, y: 128, "text-anchor": "middle", class: "node-detail"}, detail);
  }
  node("path", {d: rejected ? "M224 110h123" : "M224 110h138m-10-6 10 6-10 6", fill: "none",
    stroke: rejected ? "#8a352d" : "#476e8a", "stroke-width": 2, "stroke-dasharray": rejected ? "5 4" : "none"});
  node("text", {x: 295, y: 55, "text-anchor": "middle", class: "edge-label"}, group);
  if (rejected) {
    const stop = node("g", {id: "tls-stop", transform: "translate(347 110)", "aria-hidden": "true"});
    node("circle", {r: 13, fill: "#8a352d"}, undefined, stop);
    node("path", {d: "M-4 -4l8 8m-8 0 8-8", fill: "none", stroke: "white", "stroke-width": 2.5, "stroke-linecap": "round"}, undefined, stop);
  } else {
    const forwarding = node("g", {id: "request-forwarding"});
    node("path", {d: "M614 110h138m-10-6 10 6-10 6", fill: "none", stroke: "#476e8a", "stroke-width": 2}, undefined, forwarding);
    node("text", {x: 685, y: 55, "text-anchor": "middle", class: "edge-label"}, t("requestForwarding"), forwarding);
  }
  container.replaceChildren(svg);
}
