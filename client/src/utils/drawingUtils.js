// Generate unique stroke ID
export function generateStrokeId() {
  return `s_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

export function sortStrokesByZIndex(strokes) {
  return [...strokes].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
}

export function offsetStroke(stroke, dx, dy) {
  const s = { ...stroke };
  if (s.points) s.points = s.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  if (s.bounds) s.bounds = { ...s.bounds, x: s.bounds.x + dx, y: s.bounds.y + dy };
  if (s.start) s.start = { x: s.start.x + dx, y: s.start.y + dy };
  if (s.end) s.end = { x: s.end.x + dx, y: s.end.y + dy };
  if (s.position) s.position = { x: s.position.x + dx, y: s.position.y + dy };
  return s;
}

export function detectShapeFromPen(points) {
  if (!points || points.length < 25) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 25 || h < 25) return null;

  // Must be a closed stroke (start ≈ end)
  const first = points[0];
  const last = points[points.length - 1];
  const closeDist = Math.hypot(last.x - first.x, last.y - first.y);
  const diagonal = Math.hypot(w, h);
  if (closeDist / diagonal > 0.3) return null;

  const bounds = { x: minX, y: minY, w, h };

  // --- Corner detection for rectangles ---
  // Sample the stroke direction at regular intervals and detect sharp turns
  const step = Math.max(1, Math.floor(points.length / 60));
  const angles = [];
  for (let i = step; i < points.length - step; i += step) {
    const prev = points[i - step];
    const curr = points[i];
    const next = points[i + step];
    const a1 = Math.atan2(curr.y - prev.y, curr.x - prev.x);
    const a2 = Math.atan2(next.y - curr.y, next.x - curr.x);
    let diff = Math.abs(a2 - a1);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    angles.push({ index: i, turn: diff });
  }

  // Count sharp turns (corners) — angles > 45 degrees
  const sharpTurns = angles.filter((a) => a.turn > Math.PI / 4);

  // Rectangle: exactly 4 sharp corners (± 1 for noise)
  if (sharpTurns.length >= 3 && sharpTurns.length <= 6) {
    // Verify the straight segments between corners are actually straight
    // Check how much of the stroke lies near the bounding box edges
    const edgeTol = Math.max(10, Math.min(w, h) * 0.15);
    const onEdge = points.filter(
      (p) =>
        Math.abs(p.x - minX) < edgeTol ||
        Math.abs(p.x - maxX) < edgeTol ||
        Math.abs(p.y - minY) < edgeTol ||
        Math.abs(p.y - maxY) < edgeTol
    ).length;

    if (onEdge / points.length > 0.6) {
      return { type: "rect", bounds };
    }
  }

  // --- Ellipse detection ---
  // Check if points follow an elliptical path (uniform distance from center)
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = w / 2;
  const ry = h / 2;

  // Normalized distance from ellipse for each point
  const normalizedDists = points.map((p) => {
    const nx = (p.x - cx) / (rx || 1);
    const ny = (p.y - cy) / (ry || 1);
    return Math.sqrt(nx * nx + ny * ny);
  });
  const avgDist = normalizedDists.reduce((a, b) => a + b, 0) / normalizedDists.length;
  const distVariance =
    normalizedDists.reduce((s, d) => s + (d - avgDist) ** 2, 0) / normalizedDists.length;

  // Low variance in normalized distance = ellipse; no sharp corners
  if (distVariance < 0.04 && sharpTurns.length <= 2) {
    return { type: "ellipse", bounds };
  }

  return null;
}

function applyStrokeStyle(ctx, style) {
  ctx.strokeStyle = style.color || "#ffffff";
  ctx.lineWidth = style.width || 2;
  ctx.globalAlpha = style.opacity ?? 1;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (style.dash === "dashed") ctx.setLineDash([12, 6]);
  else if (style.dash === "dotted") ctx.setLineDash([3, 4]);
  else ctx.setLineDash([]);
}

function applyFill(ctx, style) {
  if (style.fillColor && style.fillColor !== "transparent") {
    ctx.fillStyle = style.fillColor;
    ctx.globalAlpha = (style.opacity ?? 1) * 0.5;
    return true;
  }
  return false;
}

function resetCtx(ctx) {
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

export function drawPenStroke(ctx, points, style) {
  if (!points || points.length < 2) return;
  applyStrokeStyle(ctx, style);
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  resetCtx(ctx);
}

export function drawRect(ctx, bounds, style) {
  if (!bounds) return;
  applyStrokeStyle(ctx, style);
  if (applyFill(ctx, style)) {
    ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
    ctx.globalAlpha = style.opacity ?? 1;
  }
  ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
  resetCtx(ctx);
}

export function drawEllipse(ctx, bounds, style) {
  if (!bounds) return;
  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;
  const rx = Math.abs(bounds.w / 2);
  const ry = Math.abs(bounds.h / 2);
  applyStrokeStyle(ctx, style);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  if (applyFill(ctx, style)) ctx.fill();
  ctx.globalAlpha = style.opacity ?? 1;
  ctx.stroke();
  resetCtx(ctx);
}

export function drawLine(ctx, start, end, style) {
  if (!start || !end) return;
  applyStrokeStyle(ctx, style);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  resetCtx(ctx);
}

export function drawArrow(ctx, start, end, style) {
  if (!start || !end) return;
  drawLine(ctx, start, end, style);

  const headLen = Math.max(12, (style.width || 2) * 4);
  const angle = Math.atan2(end.y - start.y, end.x - start.x);

  applyStrokeStyle(ctx, style);
  ctx.beginPath();
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(
    end.x - headLen * Math.cos(angle - Math.PI / 6),
    end.y - headLen * Math.sin(angle - Math.PI / 6)
  );
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(
    end.x - headLen * Math.cos(angle + Math.PI / 6),
    end.y - headLen * Math.sin(angle + Math.PI / 6)
  );
  ctx.stroke();
  resetCtx(ctx);
}

export function drawSticky(ctx, stroke) {
  if (!stroke.bounds) return;
  const { x, y, w, h } = stroke.bounds;
  const fill = stroke.style?.fillColor || "#fef08a";
  ctx.fillStyle = fill;
  ctx.globalAlpha = stroke.style?.opacity ?? 1;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(0,0,0,0.15)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
  if (stroke.text) {
    ctx.fillStyle = "#1e293b";
    ctx.font = "14px Inter, sans-serif";
    ctx.textBaseline = "top";
    const lines = stroke.text.split("\n");
    lines.forEach((line, i) => ctx.fillText(line, x + 8, y + 8 + i * 18));
  }
  const votes = stroke.votes?.length || 0;
  if (votes > 0) {
    ctx.fillStyle = "#3b82f6";
    ctx.beginPath();
    ctx.arc(x + w - 10, y + 10, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(votes), x + w - 10, y + 14);
    ctx.textAlign = "left";
  }
  resetCtx(ctx);
}

export function drawImageStroke(ctx, stroke) {
  if (!stroke.bounds || !stroke.src) return;
  const img = stroke._imgCache;
  if (img?.complete) {
    ctx.globalAlpha = stroke.style?.opacity ?? 1;
    ctx.drawImage(img, stroke.bounds.x, stroke.bounds.y, stroke.bounds.w, stroke.bounds.h);
    resetCtx(ctx);
  } else if (!stroke._loading) {
    stroke._loading = true;
    const el = new Image();
    el.onload = () => {
      stroke._imgCache = el;
      stroke._loading = false;
    };
    el.src = stroke.src;
  }
}

export function drawText(ctx, text, position, style, fontSize = 16) {
  if (!text || !position) return;
  ctx.fillStyle = style.color || "#ffffff";
  ctx.globalAlpha = style.opacity ?? 1;
  ctx.font = `${fontSize}px Inter, sans-serif`;
  ctx.textBaseline = "top";
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    ctx.fillText(line, position.x, position.y + i * (fontSize * 1.4));
  });
  resetCtx(ctx);
}

export function drawStroke(ctx, stroke) {
  const style = {
    color: stroke.style?.color || "#ffffff",
    width: stroke.style?.width || 2,
    opacity: stroke.style?.opacity ?? 1,
    fillColor: stroke.style?.fillColor,
    dash: stroke.style?.dash,
  };

  switch (stroke.type) {
    case "pen":
      drawPenStroke(ctx, stroke.points, style);
      break;
    case "rect":
      drawRect(ctx, stroke.bounds, style);
      break;
    case "ellipse":
      drawEllipse(ctx, stroke.bounds, style);
      break;
    case "line":
      drawLine(ctx, stroke.start, stroke.end, style);
      break;
    case "arrow":
      drawArrow(ctx, stroke.start, stroke.end, style);
      break;
    case "text":
      drawText(ctx, stroke.text, stroke.position, style, stroke.fontSize);
      break;
    case "sticky":
      drawSticky(ctx, stroke);
      break;
    case "image":
      drawImageStroke(ctx, stroke);
      break;
    default:
      break;
  }
}

export function isPointNearStroke(point, stroke, threshold = 10) {
  switch (stroke.type) {
    case "pen":
      return stroke.points?.some(
        (p) => Math.hypot(p.x - point.x, p.y - point.y) < threshold
      );
    case "rect":
      if (!stroke.bounds) return false;
      { const b = stroke.bounds;
      return (
        point.x >= b.x - threshold &&
        point.x <= b.x + b.w + threshold &&
        point.y >= b.y - threshold &&
        point.y <= b.y + b.h + threshold
      ); }
    case "ellipse":
      if (!stroke.bounds) return false;
      { const eb = stroke.bounds;
      const cx = eb.x + eb.w / 2;
      const cy = eb.y + eb.h / 2;
      const rx = Math.abs(eb.w / 2) + threshold;
      const ry = Math.abs(eb.h / 2) + threshold;
      const dx = point.x - cx;
      const dy = point.y - cy;
      return (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1; }
    case "line":
    case "arrow":
      if (!stroke.start || !stroke.end) return false;
      return distToSegment(point, stroke.start, stroke.end) < threshold;
    case "text":
      if (!stroke.position) return false;
      { const fontSize = stroke.fontSize || 16;
      const textWidth = (stroke.text?.length || 0) * fontSize * 0.6;
      const textHeight = fontSize * 1.4;
      return (
        point.x >= stroke.position.x - threshold &&
        point.x <= stroke.position.x + textWidth + threshold &&
        point.y >= stroke.position.y - threshold &&
        point.y <= stroke.position.y + textHeight + threshold
      ); }
    case "sticky":
    case "image":
      if (!stroke.bounds) return false;
      { const sb = stroke.bounds;
      return (
        point.x >= sb.x - threshold &&
        point.x <= sb.x + sb.w + threshold &&
        point.y >= sb.y - threshold &&
        point.y <= sb.y + sb.h + threshold
      ); }
    default:
      return false;
  }
}

function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
 
// Implemented corner detection heuristics 
