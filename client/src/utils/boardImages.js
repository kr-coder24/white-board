export function resolveBoardImage(stroke, boardId, shareId) {
  if (!stroke.assetId || stroke.type !== "image" || stroke.src) return stroke;
  const url = new URL(`/api/boards/${encodeURIComponent(boardId)}/assets/${encodeURIComponent(stroke.assetId)}`,
    import.meta.env.VITE_API_URL || window.location.origin);
  if (shareId) url.searchParams.set("shareId", shareId);
  return { ...stroke, src: url.href };
}

export async function portableImages(strokes) {
  const images = new Map();
  const sources = new Set(strokes.filter((stroke) => stroke.type === "image" && stroke.assetId).map((stroke) => stroke.src));
  // Fetch one image at a time to keep large exports from flooding the asset gateway.
  for (const src of sources) {
    const response = await fetch(src, { credentials: "include" });
    if (!response.ok) throw new Error("Could not download an image for this export");
    const blob = await response.blob();
    images.set(src, await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not read an image for this export"));
      reader.readAsDataURL(blob);
    }));
  }
  return strokes.map((stroke) => images.has(stroke.src) ? { ...stroke, src: images.get(stroke.src) } : stroke);
}
