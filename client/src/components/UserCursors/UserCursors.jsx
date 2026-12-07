import useCanvasStore from "../../store/canvasStore";
import { worldToScreen } from "../../utils/viewportUtils";

export default function UserCursors() {
  const { remoteCursors, viewport } = useCanvasStore();

  return (
    <div className="pointer-events-none absolute inset-0 z-20" id="user-cursors-layer">
      {Object.entries(remoteCursors).map(([cursorId, cursor]) => {
        const { x, y } = worldToScreen(cursor.x, cursor.y, viewport);

        return (
          <div
            key={cursorId}
            className="absolute"
            data-idle={Boolean(cursor.idle)}
            style={{
              left: x,
              top: y,
              transform: "translate(-3px, -3px)",
              opacity: cursor.idle ? 0.8 : 1,
            }}
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path
                d="M3 3L10 17L12 10L19 8L3 3Z"
                fill={cursor.color || "#4f8cff"}
                stroke="rgba(0,0,0,0.3)"
                strokeWidth="1"
              />
            </svg>
            <div
              className="absolute left-5 top-4 px-2 py-0.5 rounded-md text-xs font-medium whitespace-nowrap"
              style={{
                background: cursor.color || "#4f8cff",
                color: "#fff",
                fontSize: "10px",
              }}
            >
              {cursor.name}
            </div>
          </div>
        );
      })}
    </div>
  );
}
