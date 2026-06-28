import { useEffect, useRef } from "react";
import axios from "axios";
import useCanvasStore from "../store/canvasStore";

export default function useThumbnail(boardId, isOwner) {
  const strokes = useCanvasStore((s) => s.strokes);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!boardId || !isOwner || strokes.length === 0) return;

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#0f0f12";
        ctx.fillRect(0, 0, 320, 180);

        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        strokes.forEach((s) => {
          if (s.bounds) {
            minX = Math.min(minX, s.bounds.x);
            minY = Math.min(minY, s.bounds.y);
            maxX = Math.max(maxX, s.bounds.x + s.bounds.w);
            maxY = Math.max(maxY, s.bounds.y + s.bounds.h);
          }
          if (s.position) {
            minX = Math.min(minX, s.position.x);
            minY = Math.min(minY, s.position.y);
            maxX = Math.max(maxX, s.position.x + 100);
            maxY = Math.max(maxY, s.position.y + 40);
          }
        });

        if (!isFinite(minX)) return;
        const pad = 20;
        const w = maxX - minX + pad * 2;
        const h = maxY - minY + pad * 2;
        const scale = Math.min(320 / w, 180 / h, 1);
        ctx.scale(scale, scale);
        ctx.translate(-minX + pad, -minY + pad);

        const { drawStroke } = await import("../utils/drawingUtils");
        strokes.forEach((s) => drawStroke(ctx, s));

        const thumbnail = canvas.toDataURL("image/jpeg", 0.6);
        await axios.put(`/api/boards/${boardId}/thumbnail`, { thumbnail });
      } catch {
        // Non-critical
      }
    }, 5000);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [boardId, isOwner, strokes]);
}
