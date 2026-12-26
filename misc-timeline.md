```dataviewjs
const modesPath = "config/time/modes.json";
const viewPath = "bin/timeline";
let stage = `loading ${modesPath}`;
try {
  const raw = await dv.io.load(modesPath);
  if (raw == null) throw new Error("File could not be loaded");
  stage = `parsing ${modesPath}`;
  const modes = JSON.parse(raw);
  stage = `opening ${viewPath}`;
  await dv.view(viewPath, {
    source: "misc",
    pages: '"misc"',
    projectFolder: "misc/projects",
    scale: "linear",
    showUncategorized: false,
    initialBefore: "1 month",
    initialAfter: "1 month",
    COLOR_MAP: modes
  });
  if (!dv.container.querySelector(".native-timeline, .nt-error")) {
    throw new Error("View did not render. Check the view path and Dataview settings.");
  }
} catch (error) {
  const message = `Timeline failed while ${stage}: ${error.message || error}`;
  console.error(message, error);
  dv.el("pre", message, { cls: "nt-error" });
}
```
