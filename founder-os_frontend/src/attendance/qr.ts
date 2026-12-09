// attendance/qr.ts — the office QR image and the camera reader.
//
// Both sides of the scanner use this one module: HR renders the printed code
// from the payload the server owns (`FOSA1.<token>`), the phone reads it back.
// Dependencies are `qrcode` (encode) and `jsqr` (decode) — no native bridge.
import QRCode from "qrcode";
import jsQR from "jsqr";

/** SVG string for embedding (HR's print-ready code). */
export async function qrSvg(payload: string, size = 220): Promise<string> {
  return QRCode.toString(payload, {
    type: "svg",
    width: size,
    margin: 1,
    errorCorrectionLevel: "M",
    color: { dark: "#101828", light: "#ffffff" },
  });
}

export async function qrDataUrl(payload: string, size = 900): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: size,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#101828", light: "#ffffff" },
  });
}

export class ScannerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScannerError";
  }
}

/** Start the rear camera on `video`; returns a stop() that releases it. */
export async function startQrScanner(
  video: HTMLVideoElement,
  onResult: (value: string) => void,
  onError: (error: ScannerError) => void,
): Promise<() => void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    onError(new ScannerError("Camera is not available here. Open this page in Chrome on the phone."));
    return () => undefined;
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  } catch {
    onError(new ScannerError("Camera permission was denied. Allow the camera, then try again."));
    return () => undefined;
  }
  video.srcObject = stream;
  video.setAttribute("playsinline", "true");
  video.muted = true;
  try {
    await video.play();
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    onError(new ScannerError("Could not start the camera. Close other camera apps and try again."));
    return () => undefined;
  }
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let stopped = false;
  let lastScan = 0;
  let frame = 0;
  const stop = () => {
    stopped = true;
    cancelAnimationFrame(frame);
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  const tick = (time: number) => {
    if (stopped) return;
    frame = requestAnimationFrame(tick);
    if (time - lastScan < 140 || !context || video.readyState < 2) return;
    lastScan = time;
    const width = 480;
    const height = Math.round((video.videoHeight / video.videoWidth) * width) || 360;
    if (!width || !height) return;
    canvas.width = width;
    canvas.height = height;
    context.drawImage(video, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    const result = jsQR(image.data, width, height, { inversionAttempts: "dontInvert" });
    if (result?.data) {
      stop();
      onResult(result.data);
    }
  };
  frame = requestAnimationFrame(tick);
  return stop;
}
