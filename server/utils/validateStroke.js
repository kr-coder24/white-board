const MAX_POINTS = 10000;

const STROKE_TYPES = ["pen", "rect", "ellipse", "line", "arrow", "text", "image", "sticky"];

function isValidHexColor(color) {
  return typeof color === "string" && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(color);
}

/**
 * Whitelist stroke fields before persisting to MongoDB.
 */
function validateStrokePayload(raw) {
  if (!raw || typeof raw !== "object") {
    return { ok: false, message: "Invalid stroke" };
  }

  if (!raw.strokeId || typeof raw.strokeId !== "string") {
    return { ok: false, message: "strokeId required" };
  }

  if (!STROKE_TYPES.includes(raw.type)) {
    return { ok: false, message: "Invalid stroke type" };
  }

  const stroke = {
    strokeId: raw.strokeId,
    type: raw.type,
  };

  if (raw.points) {
    if (!Array.isArray(raw.points) || raw.points.length > MAX_POINTS) {
      return { ok: false, message: "Too many points" };
    }
    stroke.points = raw.points.map((p) => ({
      x: Number(p.x),
      y: Number(p.y),
    }));
  }

  if (raw.bounds) {
    stroke.bounds = {
      x: Number(raw.bounds.x),
      y: Number(raw.bounds.y),
      w: Number(raw.bounds.w),
      h: Number(raw.bounds.h),
    };
  }

  if (raw.start) {
    stroke.start = { x: Number(raw.start.x), y: Number(raw.start.y) };
  }

  if (raw.end) {
    stroke.end = { x: Number(raw.end.x), y: Number(raw.end.y) };
  }

  if (raw.text !== undefined) {
    if (typeof raw.text !== "string" || raw.text.length > 5000) {
      return { ok: false, message: "Invalid text" };
    }
    stroke.text = raw.text;
  }

  if (raw.position) {
    stroke.position = {
      x: Number(raw.position.x),
      y: Number(raw.position.y),
    };
  }

  if (raw.fontSize !== undefined) {
    stroke.fontSize = Math.min(200, Math.max(8, Number(raw.fontSize)));
  }

  if (raw.style) {
    const style = {};
    if (raw.style.color !== undefined) {
      if (!isValidHexColor(raw.style.color)) {
        return { ok: false, message: "Invalid color" };
      }
      style.color = raw.style.color;
    }
    if (raw.style.width !== undefined) {
      style.width = Math.min(50, Math.max(1, Number(raw.style.width)));
    }
    if (raw.style.opacity !== undefined) {
      style.opacity = Math.min(1, Math.max(0, Number(raw.style.opacity)));
    }
    if (raw.style.dash !== undefined) {
      if (!["solid", "dashed", "dotted"].includes(raw.style.dash)) {
        return { ok: false, message: "Invalid dash style" };
      }
      style.dash = raw.style.dash;
    }
    if (raw.style.fillColor !== undefined) {
      if (raw.style.fillColor !== "transparent" && !isValidHexColor(raw.style.fillColor)) {
        return { ok: false, message: "Invalid fill color" };
      }
      style.fillColor = raw.style.fillColor;
    }
    stroke.style = style;
  }

  if (raw.zIndex !== undefined) {
    stroke.zIndex = Number(raw.zIndex);
  }

  if (raw.src !== undefined) {
    if (typeof raw.src !== "string" || raw.src.length > 500000) {
      return { ok: false, message: "Invalid image data" };
    }
    stroke.src = raw.src;
  }

  if (raw.votes !== undefined) {
    if (!Array.isArray(raw.votes) || raw.votes.length > 100) {
      return { ok: false, message: "Invalid votes" };
    }
    stroke.votes = raw.votes;
  }

  return { ok: true, stroke };
}

module.exports = { validateStrokePayload };
