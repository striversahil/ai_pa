import QRCode from "qrcode";

export async function qrDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: 1024,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#101828", light: "#ffffff" },
  });
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
