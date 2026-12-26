# Wiki timeline

```dataviewjs
const viewPath = "bin/timeline";
try {
  await dv.view(viewPath, {
    source: "wiki",
    pages: '"wiki"',
    scale: "log",
    initialYearsBack: 2000
  });
  if (!dv.container.querySelector(".native-timeline, .nt-error")) {
    throw new Error("View did not render. Check the view path and Dataview settings.");
  }
} catch (error) {
  const message = `Timeline failed while opening ${viewPath}: ${error.message || error}`;
  console.error(message, error);
  dv.el("pre", message, { cls: "nt-error" });
}
```
