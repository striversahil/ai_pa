import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw } from "lucide-react";
import { startQrScanner, ScannerError } from "../../lib/scanner";
import { Button } from "../UI";

export default function QrScannerView({ onDecoded }: { onDecoded: (value: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const decodedRef = useRef(onDecoded);
  decodedRef.current = onDecoded;
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(true);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    setError("");
    setStarting(true);
    const video = videoRef.current;
    if (!video) return;
    startQrScanner(
      video,
      (value) => { if (active) decodedRef.current(value); },
      (scannerError: ScannerError) => { if (active) { setError(scannerError.message); setStarting(false); } },
    ).then((cleanup) => {
      if (!active) cleanup();
      else stop = cleanup;
      if (active) setStarting(false);
    });
    return () => {
      active = false;
      stop?.();
    };
  }, [attempt]);

  return (
    <div className="scanner-box">
      <video ref={videoRef} className="scanner-video" playsInline muted aria-label="Camera preview for QR scanning" />
      {!error && (
        <div className="scanner-overlay" aria-hidden="true">
          <div className="scanner-frame"><i /><i /><i /><i /></div>
          <div className="scanner-caption"><Camera size={15} /> Point the frame at the office QR</div>
        </div>
      )}
      {starting && !error && <div className="scanner-loading"><span className="spinner-wrap"><RefreshCw className="spin" size={17} /> Starting camera…</span></div>}
      {error && (
        <div className="scanner-error">
          <Camera size={24} />
          <p>{error}</p>
          <Button variant="secondary" size="sm" icon={<RefreshCw size={14} />} onClick={() => setAttempt((value) => value + 1)}>Try camera again</Button>
        </div>
      )}
    </div>
  );
}
