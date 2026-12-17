import { expect, test } from "bun:test";
import type { Step, StepReport } from "@localsim/provision";
import { renderToString } from "ink";
import { ProvisionPanel } from "../src/ui/provision-panel.tsx";

const step = (id: string, title: string): Step => ({
  id,
  title,
  check: async () => ({ ok: true, detail: "" }),
  fix: { kind: "manual", instructions: [] },
});
const steps = [
  step("brew", "Homebrew"),
  step("user", "_lsim user"),
  step("sdk", "Android SDK"),
  step("img", "Android platform-tools, emulator, system image"),
];

test("the panel shows each step's state, a card for what needs a person, and the verdict", () => {
  const reports: StepReport[] = [
    { step: steps[0] as Step, outcome: { status: "ok", detail: "4.5.2" } },
    {
      step: steps[1] as Step,
      outcome: {
        status: "manual",
        detail: "missing",
        instructions: ["sudo sh /tmp/lsim-setup.sh"],
      },
    },
  ];
  const head = { command: "rig setup", rig: "rig-alpha", note: "done steps are left alone", steps };
  const live = renderToString(
    <ProvisionPanel {...head} reports={reports} times={[200, 50]} elapsedMs={1500} frame={0} />,
    { columns: 100 },
  );
  expect(live).toContain("✓ Homebrew");
  expect(live).toContain("2/4 · 1.5s");
  expect(live).toMatch(/⠋ Android SDK\s+checking…/);
  expect(live).toContain("! _lsim user · run once on the rig");
  expect(live).toContain("sudo sh /tmp/lsim-setup.sh");

  const over = renderToString(
    <ProvisionPanel
      {...head}
      reports={reports}
      times={[200, 50]}
      elapsedMs={1500}
      frame={0}
      verdict={{ ok: false, text: "Stopped." }}
    />,
    { columns: 100 },
  );
  expect(over).not.toContain("checking…");

  // A long detail is truncated, never wrapped: the row and its time stay on one line.
  const long: StepReport = {
    step: steps[2] as Step,
    outcome: {
      status: "failed",
      detail: "missing: platform-tools, emulator, ".repeat(3),
      error: "x",
    },
  };
  const row = renderToString(
    <ProvisionPanel
      {...head}
      reports={[...reports, long]}
      times={[1, 1, 5000]}
      elapsedMs={1}
      frame={0}
    />,
    { columns: 100 },
  )
    .split("\n")
    .find((l) => l.includes("✕ Android SDK"));
  expect(row).toMatch(/failed\s+missing.*…\s+5\.0s │$/);
  expect(over).toContain("Stopped.");
});
