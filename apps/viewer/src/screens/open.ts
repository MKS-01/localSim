import { deviceAction } from "../api.ts";
import { useViewer } from "../store.ts";
import { sendControl } from "../stream/control.ts";

export const notify = (ok: boolean, text: string) =>
  useViewer.getState().setNotice(ok ? "info" : "error", text);

/**
 * Shows a running device on this Mac's own stream, then opens its screen. The rig says
 * so with a notice if it can't; the page shows it at once and is put back if so.
 */
export async function openDevice(avd: string) {
  if (sendControl({ type: "select", avd })) {
    useViewer.getState().setShown(avd);
  } else {
    // The stream has not started yet: the older way, which shows it on every viewer.
    const r = await deviceAction(avd, "select");
    if (!r.ok) return notify(false, r.text);
  }
  useViewer.getState().setView("device");
}
