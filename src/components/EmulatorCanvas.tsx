import type React from "react";
import { useEffect, useMemo } from "react";

export function EmulatorCanvas(props: {
  romName: string | null;
  overlayLines: string[];
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}) {
  const lines = useMemo(() => props.overlayLines.slice(0, 8), [props.overlayLines]);

  useEffect(() => {
    const canvas = props.canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = 640;
    const height = 480;
    canvas.width = width;
    canvas.height = height;

    let raf = 0;
    const draw = () => {
      ctx.fillStyle = "#0a0a0a";
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = "#27272a";
      ctx.fillRect(20, 20, width - 40, height - 40);

      ctx.fillStyle = "#e4e4e7";
      ctx.font = "16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.fillText("Emulator Stub", 32, 56);

      ctx.fillStyle = "#a1a1aa";
      ctx.font = "12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
      ctx.fillText(`ROM: ${props.romName ?? "(not selected)"}`, 32, 78);

      let y = 110;
      for (const l of lines) {
        ctx.fillText(l, 32, y);
        y += 18;
      }

      raf = requestAnimationFrame(draw);
    };

    draw();
    return () => {
      cancelAnimationFrame(raf);
    };
  }, [lines, props.canvasRef, props.romName]);

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
      <canvas ref={props.canvasRef} className="w-full rounded-lg bg-black" />
    </div>
  );
}
