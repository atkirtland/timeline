// Dataview executes this adapter as a script. The implementation is an ES module.
const adapter = dv.app.vault.adapter;
const folder = dv.current?.()?.file?.folder;
const localPath = folder ? `${folder}/timeline-view.js` : "timeline-view.js";
const modulePath = input?.moduleRoot != null
  ? [String(input.moduleRoot).replace(/\/$/, ""), "timeline-view.js"].filter(Boolean).join("/")
  : await adapter.exists(localPath) ? localPath : "bin/timeline/timeline-view.js";
const { run } = await import(adapter.getResourcePath(modulePath));
await run({ dv, input, app, document });
