import { drawStroke } from "./drawingUtils";

// Export the canvas as PNG
export function exportAsPng(strokes, options = {}) {
  const { padding = 50, background = "#0f0f12" } = options;

  if (!strokes || strokes.length === 0) {
    alert("Nothing to export");
    return;
  }

  // Calculate bounding box
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  strokes.forEach((stroke) => {
    if (stroke.type === "pen" && stroke.points) {
      stroke.points.forEach((p) => {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      });
    } else if (stroke.bounds) {
      minX = Math.min(minX, stroke.bounds.x);
      minY = Math.min(minY, stroke.bounds.y);
      maxX = Math.max(maxX, stroke.bounds.x + stroke.bounds.w);
      maxY = Math.max(maxY, stroke.bounds.y + stroke.bounds.h);
    } else if (stroke.start && stroke.end) {
      minX = Math.min(minX, stroke.start.x, stroke.end.x);
      minY = Math.min(minY, stroke.start.y, stroke.end.y);
      maxX = Math.max(maxX, stroke.start.x, stroke.end.x);
      maxY = Math.max(maxY, stroke.start.y, stroke.end.y);
    } else if (stroke.position) {
      minX = Math.min(minX, stroke.position.x);
      minY = Math.min(minY, stroke.position.y);
      maxX = Math.max(maxX, stroke.position.x + 200);
      maxY = Math.max(maxY, stroke.position.y + 30);
    }
  });

  const width = maxX - minX + padding * 2;
  const height = maxY - minY + padding * 2;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  // Background
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  // Translate to center
  ctx.translate(-minX + padding, -minY + padding);

  // Draw all strokes
  strokes.forEach((stroke) => drawStroke(ctx, stroke));

  // Download
  const link = document.createElement("a");
  link.download = "whiteboard-export.png";
  link.href = canvas.toDataURL("image/png");
  link.click();
}

// Export as JSON
export function exportAsJson(strokes, boardName = "whiteboard") {
  const data = JSON.stringify({ name: boardName, strokes, exportedAt: new Date().toISOString() }, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = `${boardName}.json`;
  link.href = url;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportAsSvg(strokes, boardName = "whiteboard") {
  if (!strokes?.length) {
    alert("Nothing to export");
    return;
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  strokes.forEach((stroke) => {
    if (stroke.points) stroke.points.forEach((p) => {
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
    });
    if (stroke.bounds) {
      minX = Math.min(minX, stroke.bounds.x);
      minY = Math.min(minY, stroke.bounds.y);
      maxX = Math.max(maxX, stroke.bounds.x + stroke.bounds.w);
      maxY = Math.max(maxY, stroke.bounds.y + stroke.bounds.h);
    }
    if (stroke.start && stroke.end) {
      minX = Math.min(minX, stroke.start.x, stroke.end.x);
      minY = Math.min(minY, stroke.start.y, stroke.end.y);
      maxX = Math.max(maxX, stroke.start.x, stroke.end.x);
      maxY = Math.max(maxY, stroke.start.y, stroke.end.y);
    }
  });

  const pad = 40;
  const w = maxX - minX + pad * 2;
  const h = maxY - minY + pad * 2;
  const color = (s) => s?.style?.color || "#ffffff";

  let body = "";
  strokes.forEach((s) => {
    const c = color(s);
    const sw = s.style?.width || 2;
    if (s.type === "line" || s.type === "arrow") {
      body += `<line x1="${s.start.x - minX + pad}" y1="${s.start.y - minY + pad}" x2="${s.end.x - minX + pad}" y2="${s.end.y - minY + pad}" stroke="${c}" stroke-width="${sw}" />`;
    } else if (s.type === "rect" && s.bounds) {
      body += `<rect x="${s.bounds.x - minX + pad}" y="${s.bounds.y - minY + pad}" width="${s.bounds.w}" height="${s.bounds.h}" stroke="${c}" stroke-width="${sw}" fill="none" />`;
    } else if (s.type === "ellipse" && s.bounds) {
      body += `<ellipse cx="${s.bounds.x - minX + pad + s.bounds.w / 2}" cy="${s.bounds.y - minY + pad + s.bounds.h / 2}" rx="${Math.abs(s.bounds.w / 2)}" ry="${Math.abs(s.bounds.h / 2)}" stroke="${c}" stroke-width="${sw}" fill="none" />`;
    }
  });

  const svg = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#0f0f12"/>${body}</svg>`;
  const blob = new Blob([svg], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = `${boardName}.svg`;
  link.href = url;
  link.click();
  URL.revokeObjectURL(url);
}

export function importFromJson(onImport) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (Array.isArray(data.strokes)) {
          onImport(data.strokes);
        } else {
          alert("Invalid whiteboard JSON file");
        }
      } catch {
        alert("Failed to parse JSON file");
      }
    };
    reader.readAsText(file);
  };
  input.click();
}
