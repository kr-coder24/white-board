const MAX_POINTS = 10000;
const MAX_COORDINATE = 1e8;
const MAX_IMAGE_BYTES = 2_000_000;
const STROKE_TYPES = ["pen", "rect", "square", "ellipse", "circle", "triangle", "line", "arrow", "text", "image", "sticky"];
const GEOMETRY = { pen: "points", triangle: "points", rect: "bounds", square: "bounds", ellipse: "bounds", circle: "bounds", text: "position", image: "bounds", sticky: "bounds" };

const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const isCoordinate = (value) => inRange(value, -MAX_COORDINATE, MAX_COORDINATE);
const isPoint = (value) => isRecord(value) && isCoordinate(value.x) && isCoordinate(value.y);
const isBounds = (value) => isPoint(value) && inRange(value.w, 0, MAX_COORDINATE) && inRange(value.h, 0, MAX_COORDINATE);
const isId = (value) => typeof value === "string" && /^(?!__proto__$|constructor$|prototype$)[a-zA-Z0-9_-]{1,100}$/.test(value);
const isColor = (value) => typeof value === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);
const point = ({ x, y }) => ({ x, y });
const bounds = ({ x, y, w, h }) => ({ x, y, w, h });

function validateStyle(raw) {
  if (!isRecord(raw)) return null;
  const style = {};
  const fields = {
    color: (value) => value === "auto" || isColor(value),
    width: (value) => inRange(value, 1, 50),
    opacity: (value) => inRange(value, 0, 1),
    dash: (value) => ["solid", "dashed", "dotted"].includes(value),
    fillColor: (value) => value === "transparent" || isColor(value),
  };
  for (const [name, validate] of Object.entries(fields)) {
    if (raw[name] === undefined) continue;
    if (!validate(raw[name])) return null;
    style[name] = raw[name];
  }
  return style;
}

function isImageSource(src) {
  if (typeof src !== "string" || src.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 30) return false;
  const match = /^data:image\/(png|jpeg|webp|gif|avif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  return Boolean(match && Buffer.byteLength(match[2], "base64") <= MAX_IMAGE_BYTES);
}

function validateStrokePayload(raw, { allowStoredImage = false } = {}) {
  const invalid = (message) => ({ ok: false, message });
  if (!isRecord(raw) || !isId(raw.strokeId)) return invalid("Invalid stroke ID");
  if (!STROKE_TYPES.includes(raw.type)) return invalid("Invalid stroke type");
  const stroke = { strokeId: raw.strokeId, type: raw.type };
  const geometry = GEOMETRY[raw.type];
  if (geometry === "points") {
    if (raw.type === "triangle") {
      if (!Array.isArray(raw.points) || raw.points.length !== 3 || !raw.points.every(isPoint)) return invalid("Invalid triangle corners");
      const [a, b, c] = raw.points;
      const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (area === 0) return invalid("Invalid triangle corners");
    } else if (!Array.isArray(raw.points) || raw.points.length < 2 || raw.points.length > MAX_POINTS || !raw.points.every(isPoint)) {
      return invalid("Invalid pen points");
    }
    stroke.points = raw.points.map(point);
    if (raw.type === "pen" && raw.breaks !== undefined) {
      let previous = 0;
      if (!Array.isArray(raw.breaks) || !raw.breaks.every((index) => {
        if (!Number.isInteger(index) || index - previous < 2 || index > raw.points.length - 2) return false;
        previous = index;
        return true;
      })) return invalid("Invalid pen segments");
      stroke.breaks = raw.breaks;
    }
  } else if (geometry === "bounds") {
    if (!isBounds(raw.bounds)) return invalid("Invalid shape bounds");
    if (["circle", "square"].includes(raw.type) && (raw.bounds.w === 0 || raw.bounds.w !== raw.bounds.h)) return invalid(`Invalid ${raw.type} bounds`);
    stroke.bounds = bounds(raw.bounds);
  } else if (geometry === "position") {
    if (raw.bounds !== undefined) {
      if (!isBounds(raw.bounds) || raw.bounds.w < 1 || raw.bounds.h < 1) return invalid("Invalid text box bounds");
      stroke.bounds = bounds(raw.bounds);
    } else {
      if (!isPoint(raw.position)) return invalid("Invalid text position");
      stroke.position = point(raw.position);
    }
  } else {
    if (!isPoint(raw.start) || !isPoint(raw.end)) return invalid("Invalid line endpoints");
    stroke.start = point(raw.start);
    stroke.end = point(raw.end);
  }

  if (raw.type === "image") {
    if (!allowStoredImage && !isImageSource(raw.src)) return invalid("Unsupported image or image exceeds 2 MB");
    stroke.src = raw.src;
  }
  if (raw.type === "text" || raw.type === "sticky") {
    if (raw.text !== undefined && (typeof raw.text !== "string" || raw.text.length > 5000)) return invalid("Invalid text");
    stroke.text = raw.text ?? "";
  }
  if (raw.fontSize !== undefined) {
    if (!inRange(raw.fontSize, 8, 200)) return invalid("Invalid font size");
    stroke.fontSize = raw.fontSize;
  }
  if (raw.fontFamily !== undefined) {
    if (!["sans", "hand", "mono"].includes(raw.fontFamily)) return invalid("Invalid font");
    stroke.fontFamily = raw.fontFamily;
  }
  if (raw.style !== undefined) {
    stroke.style = validateStyle(raw.style);
    if (!stroke.style) return invalid("Invalid stroke style");
  }
  if (raw.zIndex !== undefined) {
    if (!Number.isSafeInteger(raw.zIndex)) return invalid("Invalid layer order");
    stroke.zIndex = raw.zIndex;
  }
  return { ok: true, stroke };
}

function validateStrokeUpdate(existing, updates) {
  if (!isRecord(updates)) return { ok: false, message: "Invalid update" };
  const canChangeLineType = ["line", "arrow"].includes(existing.type) && ["line", "arrow"].includes(updates.type);
  const type = canChangeLineType ? updates.type : existing.type;
  const merged = { ...existing, ...updates, strokeId: existing.strokeId, type, src: existing.src };
  if (isRecord(updates.style)) merged.style = { ...existing.style, ...updates.style };
  const result = validateStrokePayload(merged, { allowStoredImage: true });
  if (!result.ok) return result;
  const changed = Object.fromEntries(Object.keys(updates)
    .filter((key) => !["strokeId", "src", "assetId"].includes(key) && (key !== "type" || canChangeLineType) && Object.hasOwn(result.stroke, key))
    .map((key) => [key, result.stroke[key]]));
  return { ok: true, updates: changed };
}

module.exports = { STROKE_TYPES, validateStrokePayload, validateStrokeUpdate, isId, isPoint, isBounds, isRecord, validateStyle };
