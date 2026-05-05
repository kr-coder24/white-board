import { useCallback, useRef } from "react";
import useCanvasStore from "../../store/canvasStore";
import { zoomAtPoint } from "../../utils/viewportUtils";

export default function useViewport(canvasRef) {
  const { viewport, setViewport } = useCanvasStore();
  const isPanning = useRef(false);
  const lastPanPos = useRef({ x: 0, y: 0 });
  const spacePressed = useRef(false);

  const startPan = useCallback(
    (e) => {
      isPanning.current = true;
      lastPanPos.current = { x: e.clientX, y: e.clientY };
    },
    []
  );

  const movePan = useCallback(
    (e) => {
      if (!isPanning.current) return;
      const dx = e.clientX - lastPanPos.current.x;
      const dy = e.clientY - lastPanPos.current.y;
      lastPanPos.current = { x: e.clientX, y: e.clientY };

      const vp = useCanvasStore.getState().viewport;
      setViewport({
        ...vp,
        offsetX: vp.offsetX + dx,
        offsetY: vp.offsetY + dy,
      });
    },
    [setViewport]
  );

  const endPan = useCallback(() => {
    isPanning.current = false;
  }, []);

  const handleWheel = useCallback(
    (e) => {
      e.preventDefault();
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;

      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;
      const vp = useCanvasStore.getState().viewport;
      const newVp = zoomAtPoint(vp, screenX, screenY, e.deltaY);
      setViewport(newVp);
    },
    [canvasRef, setViewport]
  );

  const setSpacePressed = useCallback((val) => {
    spacePressed.current = val;
  }, []);

  return {
    isPanning,
    spacePressed,
    startPan,
    movePan,
    endPan,
    handleWheel,
    setSpacePressed,
  };
}
