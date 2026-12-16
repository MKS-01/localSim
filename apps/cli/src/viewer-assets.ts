import { dirname, join } from "node:path";

export type Assets = (path: string) => Response | null;

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>localSim</title>
    <link rel="stylesheet" href="/main.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/main.js"></script>
  </body>
</html>
`;

/** Bundles the viewer in memory: the page, its CSS, and the stream worker. */
export async function buildViewer(): Promise<Assets> {
  const root = dirname(Bun.resolveSync("@localsim/viewer/main", import.meta.dir));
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
  for (const out of result.outputs) {
    const name = `/${out.path.replace(/^\.\//, "")}`;
    files.set(name, { body: await out.arrayBuffer(), type: out.type });
  }
  return (path) => {
    const f = files.get(path);
    return f ? new Response(f.body, { headers: { "content-type": f.type } }) : null;
  };
}
