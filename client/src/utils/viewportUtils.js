// Convert screen coordinates to world coordinates
export function screenToWorld(screenX, screenY, viewport) {
  return {
    x: (screenX - viewport.offsetX) / viewport.scale,
    y: (screenY - viewport.offsetY) / viewport.scale,
  };
}

// Convert world coordinates to screen coordinates
export function worldToScreen(worldX, worldY, viewport) {
  return {
    x: worldX * viewport.scale + viewport.offsetX,
    y: worldY * viewport.scale + viewport.offsetY,
  };
}

// Clamp zoom scale
export function clampScale(scale) {
  return Math.max(0.1, Math.min(5, scale));
}

// Zoom toward a point (keeps the point in the same screen position)
export function zoomAtPoint(viewport, screenX, screenY, delta) {
  const zoomFactor = delta > 0 ? 0.9 : 1.1;
  const newScale = clampScale(viewport.scale * zoomFactor);

  // Calculate new offset so the point under cursor stays fixed
  const worldX = (screenX - viewport.offsetX) / viewport.scale;
  const worldY = (screenY - viewport.offsetY) / viewport.scale;

  return {
    scale: newScale,
    offsetX: screenX - worldX * newScale,
    offsetY: screenY - worldY * newScale,
  };
}
