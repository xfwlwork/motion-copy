/// <reference lib="webworker" />
import {
  createGifStreamEncoder,
  type GifStreamEncoder,
} from "./export-encoders";

type WorkerInMessage =
  | { type: "init"; width: number; height: number; delayCs: number }
  | { type: "frame"; index: number; rgbaBuffer: ArrayBuffer }
  | { type: "finish" };

let encoder: GifStreamEncoder | null = null;

self.onmessage = (event: MessageEvent<WorkerInMessage>) => {
  const msg = event.data;
  try {
    if (msg.type === "init") {
      encoder = createGifStreamEncoder(msg.width, msg.height, msg.delayCs);
      self.postMessage({ type: "ready" });
      return;
    }
    if (msg.type === "frame") {
      if (!encoder) throw new Error("GIF 编码器尚未初始化");
      encoder.addRgbaFrame(new Uint8ClampedArray(msg.rgbaBuffer));
      self.postMessage({ type: "frame_done", index: msg.index });
      return;
    }
    if (msg.type === "finish") {
      if (!encoder) throw new Error("GIF 编码器尚未初始化");
      const blob = encoder.finishBlob();
      encoder = null;
      self.postMessage({ type: "done", blob });
    }
  } catch (err) {
    encoder = null;
    self.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "GIF Worker 编码失败",
    });
  }
};
