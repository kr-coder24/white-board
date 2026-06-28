import useCanvasStore from "../../store/canvasStore";

function getLabelPosition(stroke) {
  if (stroke.type === "pen" && stroke.points?.length) {
    const p = stroke.points[stroke.points.length - 1];
    return { x: p.x, y: p.y };
  }
  if (stroke.bounds) {
    return {
      x: stroke.bounds.x + stroke.bounds.w / 2,
      y: stroke.bounds.y + stroke.bounds.h / 2,
    };
  }
  if (stroke.start && stroke.end) {
    return {
      x: (stroke.start.x + stroke.end.x) / 2,
      y: (stroke.start.y + stroke.end.y) / 2,
    };
  }
  if (stroke.position) {
    return { x: stroke.position.x, y: stroke.position.y };
  }
  return null;
}

export default function RemoteDrawingLabels() {
  const { remoteStrokes, viewport } = useCanvasStore();

  return (
    <div className="pointer-events-none absolute inset-0 z-20" id="remote-drawing-labels">
      {Object.values(remoteStrokes).map((stroke) => {
        if (!stroke.userName) return null;
        const pos = getLabelPosition(stroke);
        if (!pos) return null;

        const screenX = pos.x * viewport.scale + viewport.offsetX;
        const screenY = pos.y * viewport.scale + viewport.offsetY;
        const color = stroke.userColor || "#4f8cff";

        return (
          <div
            key={stroke.strokeId}
            className="absolute px-2 py-0.5 rounded-md text-xs font-medium whitespace-nowrap animate-fadeIn"
            style={{
              left: `${screenX}px`,
              top: `${screenY - 24}px`,
              background: color,
              color: "#fff",
              fontSize: "10px",
              boxShadow: "0 2px 8px rgba(0,0,0,0.25)",
            }}
          >
            {stroke.userName}
          </div>
        );
      })}
    </div>
  );
}
