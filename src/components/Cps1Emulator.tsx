import { useEffect, useMemo, useRef } from "react";

const EJS_DATA_BASE = "/emulatorjs/";

type Props = {
  romFile: File;
  onCanvasReady?: (canvas: HTMLCanvasElement) => void;
};

function resetLoader() {
  const prev = document.querySelectorAll("script[data-ejs-loader]");
  for (const s of prev) s.remove();
  try {
    delete (window as any).EJS_emulator;
  } catch {
  }
}

function loadLoaderScript(src: string) {
  resetLoader();
  const script = document.createElement("script");
  script.src = `${src}?v=${Date.now()}`;
  script.async = true;
  script.dataset.ejsLoader = "1";
  document.body.appendChild(script);
}

export function Cps1Emulator(props: Props) {
  const { romFile, onCanvasReady } = props;

  const containerId = useMemo(() => `ejs-${crypto.randomUUID()}`, []);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const normalizedRomFile = romFile.name.toLowerCase() === "knights.zip" ? romFile : new File([romFile], "knights.zip", { type: romFile.type });
    const objectUrl = URL.createObjectURL(normalizedRomFile);

    (window as any).EJS_player = `#${containerId}`;
    (window as any).EJS_core = "fbneo";
    (window as any).EJS_pathtodata = EJS_DATA_BASE;
    (window as any).EJS_gameUrl = objectUrl;
    (window as any).EJS_gameID = `${normalizedRomFile.name}:${normalizedRomFile.size}:${normalizedRomFile.lastModified}`;
    (window as any).EJS_contentName = "knights.zip";
    (window as any).EJS_startOnLoaded = true;
    (window as any).EJS_disableLocalStorage = false;
    (window as any).EJS_dontExtractBIOS = true;
    const p1 = {
      0: { value: "x", value2: "BUTTON_2" },
      1: { value: "s", value2: "BUTTON_4" },
      2: { value: "v", value2: "SELECT" },
      3: { value: "enter", value2: "START" },
      4: { value: "ArrowUp", value2: "DPAD_UP" },
      5: { value: "ArrowDown", value2: "DPAD_DOWN" },
      6: { value: "ArrowLeft", value2: "DPAD_LEFT" },
      7: { value: "ArrowRight", value2: "DPAD_RIGHT" },
      8: { value: "z", value2: "BUTTON_1" },
      9: { value: "a", value2: "BUTTON_3" },
    };

    const pOther = {
      0: { value: "", value2: "BUTTON_2" },
      1: { value: "", value2: "BUTTON_4" },
      2: { value: "", value2: "SELECT" },
      3: { value: "", value2: "START" },
      4: { value: "", value2: "DPAD_UP" },
      5: { value: "", value2: "DPAD_DOWN" },
      6: { value: "", value2: "DPAD_LEFT" },
      7: { value: "", value2: "DPAD_RIGHT" },
      8: { value: "", value2: "BUTTON_1" },
      9: { value: "", value2: "BUTTON_3" },
    };

    (window as any).EJS_defaultControls = {
      0: p1,
      1: pOther,
      2: pOther,
      3: pOther,
    };

    const el = containerRef.current;
    if (el) el.innerHTML = "";

    loadLoaderScript(`${EJS_DATA_BASE}loader.js`);

    return () => {
      try {
        delete (window as any).EJS_contentName;
      } catch {
      }
      URL.revokeObjectURL(objectUrl);
    };
  }, [containerId, romFile]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const report = () => {
      const canvas = el.querySelector("canvas");
      if (canvas instanceof HTMLCanvasElement) {
        onCanvasReady?.(canvas);
        try {
          canvas.focus();
        } catch {
        }
        return true;
      }
      return false;
    };

    if (report()) return;
    const obs = new MutationObserver(() => {
      report();
    });
    obs.observe(el, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [onCanvasReady]);

  return <div ref={containerRef} id={containerId} className="h-full w-full" tabIndex={0} />;
}
