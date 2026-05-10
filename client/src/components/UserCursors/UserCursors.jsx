import useCanvasStore from "../../store/canvasStore";

export default function UserCursors() {
  const { remoteCursors, viewport } = useCanvasStore();

  return (
    <div className="pointer-events-none absolute inset-0 z-20" id="user-cursors-layer">
      {Object.entries(remoteCursors).map(([userId, cursor]) => {
        const screenX = cursor.x * viewport.scale + viewport.offsetX;
        const screenY = cursor.y * viewport.scale + viewport.offsetY;
        const opacity = cursor.stale ? 0.35 : 1;

        return (
          <div
            key={userId}
            className="absolute transition-all duration-75 ease-out"
            style={{
              left: `${screenX}px`,
              top: `${screenY}px`,
              transform: "translate(-2px, -2px)",
              opacity,
            }}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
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
