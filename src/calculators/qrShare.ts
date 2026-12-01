// Phone-to-phone sharing with QR codes, no internet needed: one phone shows a
// plan as a code, the other scans it with its camera inside the app. The code
// holds a share link with the plan deflated (lib/planCompress.ts), so a
// phone's own camera app can open it too. The code maker and reader load only
// when used; both are saved for offline with the rest of the app.

import { compactShareUrl, shareHashFromScan } from "../lib/planCompress";
import { rfIcon } from "../ui/rfIcons";

/** The tools whose plans travel by QR code. */
const PLAN_TOOLS = ["plan", "link", "coverage", "mesh"];

/** A modal dialog with a title and a Close button; removed from the page when closed. */
function dialog(title: string): { box: HTMLDialogElement; body: HTMLElement } {
  const box = document.createElement("dialog");
  box.className = "qr-dialog";
  box.innerHTML = `<div class="qr-head"><h2>${title}</h2><button type="button" class="secondary icon-btn" data-qr="close" aria-label="Close">${rfIcon("close")}</button></div><div class="qr-body"></div>`;
  box.querySelector('[data-qr="close"]')!.addEventListener("click", () => box.close());
  box.addEventListener("close", () => box.remove());
  // A tap on the dimmed area outside closes it.
  box.addEventListener("click", (e) => {
    if (e.target === box) box.close();
  });
  document.body.append(box);
  box.showModal();
  return { box, body: box.querySelector<HTMLElement>(".qr-body")! };
}

/** Shows a plan's share link as a QR code, or says it's too big for one. */
export async function showPlanQr(shareUrl: string): Promise<void> {
  const { body } = dialog("Scan to open this plan");
  body.innerHTML = '<p class="qr-note">Making the code…</p>';
  const [url, { default: qrcode }] = await Promise.all([compactShareUrl(shareUrl), import("qrcode-generator")]);
  let svg = "";
  try {
    const qr = qrcode(0, "L");
    qr.addData(url);
    qr.make();
    svg = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  } catch {
    // Too much data for the largest code.
  }
  body.innerHTML = svg
    ? `<div class="qr-code">${svg}</div>
       <p class="qr-note">On the other phone: open RF Toolkit, then Share, Scan QR. Its camera app works too.</p>
       <p class="qr-note muted">Anyone who scans it sees these locations.</p>`
    : '<p class="qr-note">This plan is too big for one QR code. Use Send link instead.</p>';
}

/**
 * Opens the camera and watches for an RF Toolkit QR code. On a good one,
 * opens its plan; anything else is ignored with a note. The camera stops when
 * the dialog closes.
 */
export async function scanPlanQr(): Promise<void> {
  const { box, body } = dialog("Scan a plan");
  body.innerHTML = `<div class="qr-video"><video playsinline muted></video><span class="qr-frame" aria-hidden="true"></span></div>
    <p class="qr-note" data-qr="status" role="status">Starting the camera…</p>`;
  const video = body.querySelector("video")!;
  const status = body.querySelector<HTMLElement>('[data-qr="status"]')!;
  let stream: MediaStream | undefined;
  let frame = 0;
  let done = false;
  // Stops the camera and the frame loop.
  const stop = () => {
    done = true;
    cancelAnimationFrame(frame);
    stream?.getTracks().forEach((t) => t.stop());
  };
  box.addEventListener("close", stop);

  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch {
    status.textContent = "The camera isn't available. Allow camera access for this site, or open the plan by link.";
    return;
  }
  if (done) return stop();
  video.srcObject = stream;
  await video.play().catch(() => {});
  status.textContent = "Point the camera at the code.";

  // The browser's own reader where there is one (Chrome on Android); jsQR otherwise (iPhone).
  type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };
  const Native = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
  let native: Detector | undefined;
  try {
    native = Native ? new Native({ formats: ["qr_code"] }) : undefined;
  } catch {
    native = undefined;
  }
  const jsQR = native ? undefined : (await import("jsqr")).default;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

  // Reads one frame; on a plan, opens it.
  const read = async () => {
    if (done) return;
    let text: string | undefined;
    if (video.readyState >= 2 && video.videoWidth) {
      if (native) {
        text = (await native.detect(video).catch(() => []))[0]?.rawValue;
      } else if (jsQR) {
        // Scaled down: faster, and plenty for a code filling the frame.
        const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        text = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" })?.data;
      }
    }
    if (text) {
      const hash = shareHashFromScan(text, PLAN_TOOLS);
      if (hash) {
        box.close();
        location.hash = hash;
        return;
      }
      status.textContent = "That code isn't an RF Toolkit plan.";
    }
    if (!done) frame = requestAnimationFrame(() => void read());
  };
  void read();
}
