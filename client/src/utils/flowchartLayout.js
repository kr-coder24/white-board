import dagre from "@dagrejs/dagre";
import { BOARD_FONTS } from "./boardAppearance";
import { stickyLines } from "./drawingUtils";

const NODE_COLORS = { start: "#c8efd8", step: "#e8e4fc", decision: "#fde5ad", end: "#cce8fb" };
const NODE_WIDTH = 192;

function bendPoints(points) {
  const turns = points.filter((point, index) => {
    if (index === 0 || index === points.length - 1) return true;
    const a = points[index - 1];
    const b = points[index + 1];
    return Math.abs((point.x - a.x) * (b.y - point.y) - (point.y - a.y) * (b.x - point.x)) > 1;
  });
  if (turns.length <= 6) return turns;
  return Array.from({ length: 6 }, (_, index) => turns[Math.round(index * (turns.length - 1) / 5)]);
}

export function layoutFlowchart({ nodes, edges }) {
  const ctx = document.createElement("canvas").getContext("2d");
  const graph = new dagre.graphlib.Graph().setGraph({ rankdir: "TB", nodesep: 48, ranksep: 58, marginx: 20, marginy: 20 });
  const key = (id) => `node-${id}`;
  for (const node of nodes) {
    const lines = stickyLines({ text: node.label, bounds: { w: NODE_WIDTH, h: 240 } }, ctx);
    graph.setNode(key(node.id), { width: NODE_WIDTH, height: Math.max(58, lines.length * 20 + 24) });
  }
  for (const edge of edges) {
    ctx.font = `14px ${BOARD_FONTS.sans}`;
    const width = edge.label ? Math.ceil(ctx.measureText(edge.label).width) + 24 : 0;
    graph.setEdge(key(edge.from), key(edge.to), { width, height: edge.label ? 24 : 0, labelpos: "l" });
  }
  dagre.layout(graph);

  const elements = [];
  for (const edge of edges) {
    const path = graph.edge(key(edge.from), key(edge.to));
    const points = bendPoints(path.points);
    for (let index = 1; index < points.length; index++) {
      const start = points[index - 1];
      const end = points[index];
      if (Math.hypot(end.x - start.x, end.y - start.y) < 0.5) continue;
      elements.push({ type: index === points.length - 1 ? "arrow" : "line", start, end, style: { color: "auto", width: 2 } });
    }
    if (edge.label && Number.isFinite(path.x) && Number.isFinite(path.y)) {
      elements.push({ type: "text", bounds: { x: path.x - path.width / 2, y: path.y - 12, w: path.width, h: 28 },
        text: edge.label, fontSize: 14, fontFamily: "sans", style: { color: "auto" } });
    }
  }
  for (const node of nodes) {
    const { x, y, width, height } = graph.node(key(node.id));
    elements.push({ type: "sticky", bounds: { x: x - width / 2, y: y - height / 2, w: width, h: height },
      text: node.label, fontFamily: "sans", style: { fillColor: NODE_COLORS[node.kind] || NODE_COLORS.step, opacity: 1 } });
  }
  const { width, height } = graph.graph();
  return { elements, width, height };
}
