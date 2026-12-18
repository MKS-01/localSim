import {
  type ActionReply,
  Activity,
  DeviceList,
  HostMemory,
  LIMITS,
  RigStatus,
} from "@localsim/protocol";
import { useEffect } from "react";

// Everything goes to the lsim proxy on this page's own origin; it holds the rig keys.

/** Why the rig could not be asked, in words for the page. */
function why(status: number | null): string {
  if (status === null) return "no answer";
  if (status === 502) return "rig unreachable";
  if (status === 404) return "lsimd on the rig is older than this dashboard";
  if (status === 401) return "this page's session ended: run lsim open again";
  return `the rig answered ${status}`;
}

/** A request that gives up after a few seconds: a dead link must not leave the page waiting. */
async function ask(path: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, { signal: AbortSignal.timeout(4000) });
  } catch {
    throw new Error(why(null));
  }
  if (!res.ok) throw new Error(why(res.status));
  return res;
}

export async function getDevices(): Promise<DeviceList> {
  return DeviceList.parse(await (await ask("/api/devices")).json());
}

export async function getRig(): Promise<RigStatus> {
  return RigStatus.parse(await (await ask("/api/rig")).json());
}

export async function getActivity(): Promise<Activity> {
  return Activity.parse(await (await ask("/api/activity")).json());
}

export type DeviceAction = "boot" | "stop" | "select";

/** `confirm` repeats a boot that lsimd asked about ("past comfortable: boot anyway?"). */
export async function deviceAction(
  avd: string,
  action: DeviceAction,
  confirm = false,
): Promise<ActionReply> {
  try {
    const res = await fetch(
      `/api/devices/${encodeURIComponent(avd)}/${action}${confirm ? "?confirm=1" : ""}`,
      { method: "POST" },
    );
    const body = (await res.json().catch(() => null)) as ActionReply | null;
    return body ?? { ok: false, text: `The rig answered ${res.status}.` };
  } catch {
    return { ok: false, text: "The rig is not reachable." };
  }
}

export const MAX_BUILD_BYTES = LIMITS.installBytes;

/** Uploads one APK; XHR rather than fetch, because only XHR reports upload progress. */
export function installBuild(
  avd: string,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<ActionReply> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/devices/${encodeURIComponent(avd)}/install`);
    xhr.setRequestHeader("content-type", "application/vnd.android.package-archive");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      try {
        resolve(JSON.parse(xhr.responseText) as ActionReply);
      } catch {
        resolve({
          ok: false,
          text: xhr.status === 413 ? "That build is too large." : `The rig answered ${xhr.status}.`,
        });
      }
    };
    xhr.onerror = () => resolve({ ok: false, text: "The upload failed: rig not reachable." });
    xhr.send(file);
  });
}

/** Runs fn now and every ms while the tab is visible. */
export function usePoll(fn: () => void, ms: number, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    fn();
    const t = setInterval(() => document.visibilityState === "visible" && fn(), ms);
    return () => clearInterval(t);
  }, [fn, ms, enabled]);
}

/** How this Mac reaches the rig ("Thunderbolt", "Wi-Fi", …), from the local proxy; null if unknown. */
export async function getVia(): Promise<string | null> {
  try {
    const res = await fetch("/local/link");
    if (!res.ok) return null;
    const body = (await res.json()) as { via?: unknown };
    return typeof body.via === "string" ? body.via.slice(0, 16) : null;
  } catch {
    return null;
  }
}

/** This Mac's CPU and memory, from the local proxy; null if it can't say. */
export async function getHost(): Promise<{ cpu: number; memory: HostMemory | null } | null> {
  try {
    const res = await fetch("/local/host");
    if (!res.ok) return null;
    const body = (await res.json()) as { cpu?: unknown; memory?: unknown } | null;
    const memory = HostMemory.safeParse(body?.memory);
    const cpu = typeof body?.cpu === "number" ? Math.min(1, Math.max(0, body.cpu)) : 0;
    return { cpu, memory: memory.success ? memory.data : null };
  } catch {
    return null;
  }
}
