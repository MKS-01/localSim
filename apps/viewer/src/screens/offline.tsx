import { useState } from "react";
import { LinkArt, StatusIcon } from "./art.tsx";
import s from "./screens.module.css";

/**
 * What every page shows when this Mac can't reach the rig: why it might be, what to run,
 * and a retry. The stream reconnects by itself; Try again only asks sooner.
 */
export function RigOffline({
  rig,
  reason,
  lastSeen,
  retry,
}: {
  rig: string;
  reason?: string | null;
  lastSeen?: number | null;
  retry: () => void | Promise<void>;
}) {
  const [trying, setTrying] = useState(false);
  return (
    <div className={s.problem} role="status">
      <LinkArt state="broken" right={rig} />
      <b className={s.bad}>
        <StatusIcon kind="bad" /> No rig connected
      </b>
      <p>
        This Mac can't reach lsimd on {rig}
        {reason ? ` (${reason})` : ""}.
        {lastSeen ? ` Last seen at ${new Date(lastSeen).toTimeString().slice(0, 5)}.` : ""} It keeps
        retrying in the background.
      </p>
      <ol>
        <li>Check the Thunderbolt cable between the two Macs, and that the rig is awake.</li>
        <li>
          First time on this Mac? Pin the two Macs: <code>lsim pin</code>
        </li>
        <li>
          Start lsimd on the rig: <code>lsim rig deploy --source emulator</code>
        </li>
        <li>
          Still nothing? Check the rig: <code>lsim doctor</code>
        </li>
      </ol>
      <div>
        <button
          type="button"
          className={s.button}
          disabled={trying}
          onClick={async () => {
            setTrying(true);
            await retry();
            setTrying(false);
          }}
        >
          {trying ? "Trying…" : "Try again"}
        </button>
      </div>
    </div>
  );
}
