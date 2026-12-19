import { expect, test } from "bun:test";
import { renderToString } from "ink";
import { HomeMenu, type RigLink } from "../src/ui/home.tsx";
import { OpenPanel } from "../src/ui/open-panel.tsx";
import { TaskPanel } from "../src/ui/tasks.tsx";

const draw = (node: React.ReactNode) => renderToString(node, { columns: 100 });

test("each screen shows its state: menu selection, live link, and a stopped task run", () => {
  const menu = (link: RigLink | null) =>
    draw(<HomeMenu rig="rig-alpha" pinned source="emulator" selected={1} link={link} frame={0} />);
  expect(menu(null)).toMatch(/› pair/);
  // The rig's half of pairing is reachable from the menu, not only by knowing the flag.
  expect(menu(null)).toContain("pair --on-rig");
  expect(menu(null)).toContain("(source emulator)");
  expect(menu(null)).toContain("rig-alpha ⠋ checking…");
  expect(menu({ state: "connected", rttMs: 2.6 })).toContain("rig-alpha ✓ connected · 3 ms");
  expect(menu({ state: "no-daemon" })).toContain("Run rig deploy to start mmld.");
  expect(menu({ state: "offline" })).toContain("✕ not connected");

  const open = draw(
    <OpenPanel
      rig="rig-alpha"
      url="http://127.0.0.1:7410"
      viewers={1}
      note=""
      link={{
        linked: true,
        rttMs: 3.2,
        running: 1,
        device: {
          avd: "p8",
          name: "Pixel 8",
          platform: "android",
          api: 35,
          abi: null,
          state: "running",
        },
      }}
    />,
  );
  expect(open).toContain("✓ rig-alpha · 3 ms");
  expect(open).toContain("android Pixel 8 · 35");
  expect(open).toContain("1 connected");
  expect(
    draw(<OpenPanel rig="rig-alpha" url="u" viewers={0} note="" link={{ linked: false }} />),
  ).toContain("✕ unreachable");

  const tasks = [
    { title: "Find the rig's bridge address", run: async () => "" },
    { title: "Copy the source to the rig", run: async () => "" },
    { title: "Start mmld", run: async () => "" },
  ];
  const stopped = draw(
    <TaskPanel
      head={{ command: "rig deploy", right: "rig-alpha" }}
      tasks={tasks}
      frame={0}
      results={[
        { ok: true, detail: "10.0.0.2", ms: 10 },
        { ok: false, error: "rsync: connection refused", ms: 5000 },
      ]}
    />,
  );
  expect(stopped).toContain("✕ Copy the source to the rig");
  expect(stopped).toContain("rsync: connection refused");
  expect(stopped).not.toContain("working…");
});
