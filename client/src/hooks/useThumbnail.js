import { useEffect } from "react";
import axios from "axios";
import useCanvasStore from "../store/canvasStore";
import { drawStroke, getStrokeBounds, loadBoardImage, sortStrokesByZIndex } from "../utils/drawingUtils";

export default function useThumbnail(boardId, isOwner) {
  const strokes = useCanvasStore((state) => state.strokes);
  const saveStatus = useCanvasStore((state) => state.saveStatus);

  useEffect(() => {
    if (!boardId || !isOwner || saveStatus !== "saved") return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--color-canvas-bg").trim() || "#0f0f12";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        for (const stroke of strokes) {
          const bounds = getStrokeBounds(stroke, ctx);
          if (!bounds) continue;
          left = Math.min(left, bounds.x);
          top = Math.min(top, bounds.y);
          right = Math.max(right, bounds.x + bounds.w);
          bottom = Math.max(bottom, bounds.y + bounds.h);
        }
        if (Number.isFinite(left)) {
          const images = new Map();
          const scale = Math.min(288 / Math.max(1, right - left), 148 / Math.max(1, bottom - top), 1);
          const candidates = strokes.filter((stroke) => stroke.type === "image" && stroke.src &&
            Math.min(stroke.bounds?.w, stroke.bounds?.h) * scale >= 3);
          candidates.sort((a, b) => b.bounds.w * b.bounds.h - a.bounds.w * a.bounds.h);
          const sources = [...new Set(candidates.map((stroke) => stroke.src))].slice(0, 12);
          await Promise.allSettled(sources.map(async (src) => images.set(src, await loadBoardImage(src))));
          if (controller.signal.aborted) return;
          ctx.translate((320 - (right - left) * scale) / 2, (180 - (bottom - top) * scale) / 2);
          ctx.scale(scale, scale);
          ctx.translate(-left, -top);
          for (const stroke of sortStrokesByZIndex(strokes)) drawStroke(ctx, stroke, images);
        }
        await axios.put(`/api/boards/${boardId}/thumbnail`, { thumbnail: canvas.toDataURL("image/jpeg", 0.6) }, { signal: controller.signal });
      } catch {
        // A failed thumbnail never blocks editing or saving the board.
      }
    }, 5000);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [boardId, isOwner, strokes, saveStatus]);
}
