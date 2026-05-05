export type Seat = 1 | 2 | 3 | 4;

export type InputEvent = {
  seat: Seat;
  ts: number;
  kind: "down" | "up";
  key: "up" | "down" | "left" | "right" | "a" | "b" | "c" | "d" | "coin" | "start";
};

export function mapKeyboardEventToInputKey(e: KeyboardEvent): InputEvent["key"] | null {
  const k = e.key.toLowerCase();
  if (k === "arrowup" || k === "w") return "up";
  if (k === "arrowdown" || k === "s") return "down";
  if (k === "arrowleft" || k === "a") return "left";
  if (k === "arrowright" || k === "d") return "right";
  if (k === "z" || k === "j") return "a";
  if (k === "x" || k === "k") return "b";
  if (k === "c" || k === "l") return "c";
  if (k === "v" || k === "i") return "d";
  if (k === "shift") return "coin";
  if (k === "enter") return "start";
  return null;
}

export function makeInputEvent(args: { seat: Seat; kind: InputEvent["kind"]; key: InputEvent["key"] }): InputEvent {
  return { seat: args.seat, kind: args.kind, key: args.key, ts: Date.now() };
}

