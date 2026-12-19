import { dirname, join } from "node:path";

export type Assets = (path: string) => Response | null;

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>mac-mobile-lab</title>
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="stylesheet" href="/main.css" />
    <style>
      .boot { min-height: 100vh; display: grid; place-content: center; justify-items: center; gap: 14px; color: var(--dim); font-family: var(--font-body); font-size: 13px; }
      .boot b { color: var(--text); font-family: var(--font-display); font-size: 15px; letter-spacing: 0.02em; }
      .boot svg { animation: boot-spin 900ms linear infinite; }
      @keyframes boot-spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .boot svg { animation: none; } }
    </style>
  </head>
  <body>
    <div id="root">
      <div class="boot" role="status">
        <img src="/icon.svg" alt="" width="64" height="64" />
        <b>mac-mobile-lab</b>
        <svg viewBox="0 0 16 16" width="20" height="20" fill="none" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" stroke="var(--line)" />
          <path d="M8 1.5 a6.5 6.5 0 0 1 6.5 6.5" stroke="var(--accent)" />
        </svg>
        <span>Loading the viewer</span>
      </div>
    </div>
    <script type="module" src="/main.js"></script>
  </body>
</html>
`;

/** Bundles the viewer in memory: the page, its CSS, and the stream worker. */
export async function buildViewer(): Promise<Assets> {
  const root = dirname(Bun.resolveSync("@mml/viewer/main", import.meta.dir));
  const result = await Bun.build({
    entrypoints: [join(root, "main.tsx"), join(root, "stream/worker.ts")],
    target: "browser",
    minify: true,
    naming: "[name].[ext]",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  if (!result.success) {
    throw new Error(`viewer build failed:\n${result.logs.map((l) => l.message).join("\n")}`);
  }

  const files = new Map<string, { body: ArrayBuffer; type: string }>();
  files.set("/", { body: new TextEncoder().encode(PAGE).buffer as ArrayBuffer, type: "text/html" });
  // A file, not a data: URI, which the proxy's CSP refuses.
  const icon = await Bun.file(join(root, "icon.svg")).arrayBuffer();
  files.set("/icon.svg", { body: icon, type: "image/svg+xml" });
  for (const out of result.outputs) {
    const name = `/${out.path.replace(/^\.\//, "")}`;
    files.set(name, { body: await out.arrayBuffer(), type: out.type });
  }
  return (path) => {
    const f = files.get(path);
    // Fixed names, rebuilt on every start: no-store, so a browser never runs an older bundle.
    return f
      ? new Response(f.body, { headers: { "content-type": f.type, "cache-control": "no-store" } })
      : null;
  };
}
