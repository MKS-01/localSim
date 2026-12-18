import type { DeviceManager } from "./port.ts";

/**
 * Several managers as one list. Each but the first owns the ids that start with its
 * prefix ("usb-", "ios-"); one of them failing never hides the others' devices.
 */
export function combineDevices(
  base: DeviceManager,
  byPrefix: Record<string, DeviceManager>,
): DeviceManager {
  const others = Object.entries(byPrefix);
  const owner = (id: string) => others.find(([p]) => id.startsWith(p))?.[1] ?? base;
  const gather = async <T>(ask: (m: DeviceManager) => Promise<T[]> | undefined): Promise<T[]> => {
    const rest = others.map(([, m]) => Promise.resolve(ask(m)).catch(() => undefined));
    return (await Promise.all([ask(base), ...rest])).flatMap((r) => r ?? []);
  };
  return {
    list: () => gather((m) => m.list()),
    memory: () => gather((m) => m.memory?.()),
    workloads: () => gather((m) => m.workloads?.()),
    boot: (id) => owner(id).boot(id),
    stop: (id) => owner(id).stop(id),
    open: (id) => owner(id).open(id),
    install: (id, build) => owner(id).install(id, build),
  };
}
