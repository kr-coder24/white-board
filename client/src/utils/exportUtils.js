import { drawStroke, getStrokeBounds, getTextLayout, loadBoardImage, penSegments, sortStrokesByZIndex, stickyLines } from "./drawingUtils";
import { BOARD_FONTS, inkColor } from "./boardAppearance";
import { portableImages } from "./boardImages";

const PORTABLE_FIELDS = ["strokeId", "type", "style", "points", "breaks", "bounds", "start", "end", "text", "position", "fontSize", "fontFamily", "zIndex", "src"];

function download(blob, name, extension) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = `${name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") || "whiteboard"}.${extension}`;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function boardBounds(strokes, ctx) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const stroke of strokes) {
    const bounds = getStrokeBounds(stroke, ctx);
    if (!bounds) continue;
    const pad = Math.max(24, (stroke.style?.width || 1) * 4);
    left = Math.min(left, bounds.x - pad);
    top = Math.min(top, bounds.y - pad);
    right = Math.max(right, bounds.x + bounds.w + pad);
    bottom = Math.max(bottom, bounds.y + bounds.h + pad);
  }
  if (!Number.isFinite(left + top + right + bottom)) throw new Error("Nothing to export");
  return { x: left, y: top, w: Math.ceil(right - left), h: Math.ceil(bottom - top) };
}

export async function exportAsPng(strokes, boardName, background) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const bounds = boardBounds(strokes, ctx);
  if (bounds.w * bounds.h > 24_000_000 || Math.max(bounds.w, bounds.h) > 8192) {
    throw new Error("This board is too large for PNG. Export SVG or JSON instead.");
  }
  const images = new Map();
  const sources = new Set(strokes.filter((stroke) => stroke.type === "image").map((stroke) => stroke.src));
  await Promise.all([...sources].map(async (src) => images.set(src, await loadBoardImage(src))));
  canvas.width = bounds.w;
  canvas.height = bounds.h;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(-bounds.x, -bounds.y);
  for (const stroke of sortStrokesByZIndex(strokes)) drawStroke(ctx, stroke, images, background);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not render a PNG for this board");
  download(blob, boardName, "png");
}

export async function exportAsJson(strokes, boardName) {
  const elements = sortStrokesByZIndex(await portableImages(strokes)).map((stroke) => Object.fromEntries(PORTABLE_FIELDS
    .filter((field) => stroke[field] !== undefined).map((field) => [field, stroke[field]])));
  const data = { version: 1, name: boardName, strokes: elements };
  download(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), boardName, "json");
}

const escapeXml = (value) => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "�")
  .replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]);

function toSvg(stroke, background, ctx) {
  const attrs = (fields) => Object.entries(fields).map(([key, value]) => `${key}="${escapeXml(value)}"`).join(" ");
  const style = stroke.style || {};
  const color = inkColor(style.color, background);
  const paint = attrs({ stroke: color, "stroke-width": style.width ?? 2,
    "stroke-linecap": "round", "stroke-linejoin": "round", opacity: style.opacity ?? 1,
    "stroke-dasharray": { dashed: "12 6", dotted: "3 4" }[style.dash] || "none" });
  const fill = attrs({ fill: style.fillColor && style.fillColor !== "transparent" ? style.fillColor : "none", "fill-opacity": 0.5 });
  const position = (point) => `${point.x} ${point.y}`;
  const text = (value, x, y, fontSize, color, lineHeight) => {
    const lines = (value || "").split("\n");
    return `<text ${attrs({ fill: color, "font-size": fontSize, "font-family": BOARD_FONTS[stroke.fontFamily] || BOARD_FONTS.sans, opacity: style.opacity ?? 1, "dominant-baseline": "hanging", "xml:space": "preserve" })}>${lines.map((line, index) => `<tspan ${attrs({ x, y: y + index * lineHeight })}>${escapeXml(line)}</tspan>`).join("")}</text>`;
  };
  if (stroke.type === "pen") {
    return penSegments(stroke).filter((points) => points.length >= 2).map((points) => {
      let d = `M${position(points[0])}`;
      for (let index = 1; index < points.length - 1; index++) {
        const p = points[index];
        const next = points[index + 1];
        d += ` Q${position(p)} ${(p.x + next.x) / 2} ${(p.y + next.y) / 2}`;
      }
      return `<path ${attrs({ d: `${d} L${position(points.at(-1))}` })} fill="none" ${paint}/>`;
    }).join("");
  }
  if (stroke.type === "line" || stroke.type === "arrow") {
    if (!stroke.start || !stroke.end) return "";
    const { start, end } = stroke;
    let d = `M${position(start)} L${position(end)}`;
    if (stroke.type === "arrow") {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const length = Math.max(12, (style.width || 2) * 4);
      for (const side of [-1, 1]) {
        const direction = angle + side * Math.PI / 6;
        d += ` M${position(end)} L${end.x - length * Math.cos(direction)} ${end.y - length * Math.sin(direction)}`;
      }
    }
    return `<path ${attrs({ d })} fill="none" ${paint}/>`;
  }
  if (stroke.type === "text") {
    const layout = getTextLayout(stroke, ctx);
    return layout ? text(layout.lines.join("\n"), layout.x, layout.y, layout.fontSize, color, layout.lineHeight) : "";
  }
  if (stroke.type === "triangle" && stroke.points?.length === 3) {
    return `<polygon ${attrs({ points: stroke.points.map(({ x, y }) => `${x},${y}`).join(" ") })} ${paint} ${fill}/>`;
  }
  if (!stroke.bounds) return "";
  const { x, y, w, h } = stroke.bounds;
  const box = { x, y, width: w, height: h };
  if (stroke.type === "rect" || stroke.type === "square") return `<rect ${attrs(box)} ${paint} ${fill}/>`;
  if (stroke.type === "ellipse") return `<ellipse ${attrs({ cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2 })} ${paint} ${fill}/>`;
  if (stroke.type === "circle") return `<circle ${attrs({ cx: x + w / 2, cy: y + h / 2, r: w / 2 })} ${paint} ${fill}/>`;
  if (stroke.type === "image") {
    if (!/^data:image\/(png|jpeg|gif|webp|avif);base64,[a-z0-9+/]+={0,2}$/i.test(stroke.src)) throw new Error("An image on this board cannot be embedded in SVG");
    return `<image ${attrs({ ...box, href: stroke.src, opacity: style.opacity ?? 1, preserveAspectRatio: "none" })}/>`;
  }
  if (stroke.type === "sticky") {
    const votes = stroke.votes?.length || 0;
    const note = stickyLines(stroke, ctx).join("\n");
    const badge = votes ? `<circle ${attrs({ cx: x + w - 12, cy: y + h - 12, r: 9, fill: "#5650cc" })}/><text ${attrs({ x: x + w - 12, y: y + h - 12, fill: "white", "font-size": 10, "font-family": "Arial, sans-serif", "text-anchor": "middle", "dominant-baseline": "central" })}>${votes}</text>` : "";
    return `<rect ${attrs({ ...box, fill: style.fillColor || "#fef08a", opacity: style.opacity ?? 1, stroke: "#00000026" })}/>${note ? text(note, x + 8, y + 8, 16, "#1e293b", 20) : ""}${badge}`;
  }
  return "";
}

export async function exportAsSvg(strokes, boardName, background) {
  const ctx = document.createElement("canvas").getContext("2d");
  const { x, y, w, h } = boardBounds(strokes, ctx);
  const content = sortStrokesByZIndex(await portableImages(strokes)).map((stroke) => toSvg(stroke, background, ctx)).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(background)}"/>${content}</svg>`;
  download(new Blob([svg], { type: "image/svg+xml" }), boardName, "svg");
}

export function importFromJson() {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.oncancel = () => resolve(null);
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (file.size > 10_000_000) return reject(new Error("Board files must be under 10 MB"));
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data?.strokes) || (data.version !== undefined && data.version !== 1)) throw new Error();
        resolve(data);
      } catch {
        reject(new Error("Choose a valid whiteboard JSON file"));
      }
    };
    input.click();
  });
}
