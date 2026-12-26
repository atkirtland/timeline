const DAY = 86400000;
const DATE_RE = /(?:^|\s)(🛫|⏳|📅|✅|➕)\s*(\d{4}-\d{2}-\d{2})(?=\s|$)/gu;
const YEAR_NUMBER = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e-?\\d+)?";
const CALENDAR_DATE = "\\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\\d|3[01]))?";
const DATE_TOKEN = "(?:" + CALENDAR_DATE + "|" + YEAR_NUMBER + ")";
const WIKI_RANGE_RE = new RegExp("^\\s*(" + DATE_TOKEN + ")\\s*–\\s*(" + DATE_TOKEN + ")\\s+(.+?)\\s*$");
const WIKI_OPEN_RANGE_RE = new RegExp("^\\s*(" + DATE_TOKEN + ")\\s*–\\s+(.+?)\\s*$");
const WIKI_POINT_RE = new RegExp("^\\s*([+-]?\\d+e0|" + CALENDAR_DATE + "e0)\\s+(.+?)\\s*$");
function dateMs(value) {
  if (!value) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    if (Number.isInteger(value) && value >= 1000 && value <= 9999)
      return Date.parse(String(value).padStart(4, "0") + "-01-01T00:00:00Z");
    return value;
  }
  if (value.ts != null) { const n = Number(value.ts); return Number.isFinite(n) ? n : null; }
  const raw = typeof value === "string" ? value : value.toISODate?.() || String(value);
  const match = raw.match(/\d{4}-\d{2}-\d{2}/);
  if (!match) return null;
  const ms = Date.parse(match[0] + "T00:00:00Z");
  return Number.isFinite(ms) ? ms : null;
}

function iso(ms) { return ms == null ? null : new Date(ms).toISOString().slice(0, 10); }

function timelineCategoryColor(value, colorMap = []) {
  if (value == null) return null;
  const category = Array.isArray(value) ? value.map(String).join("") : String(value);
  if (colorMap && !Array.isArray(colorMap) && typeof colorMap === "object") {
    const match = Object.entries(colorMap).find(([key, entry]) => {
      if (key === "default" || entry == null || typeof entry !== "object" || entry.pattern == null) return false;
      try { return new RegExp(String(entry.pattern)).test(category); }
      catch (e) { return false; }
    });
    const fallback = colorMap.default;
    const color = match?.[1]?.color ?? (fallback && typeof fallback === "object" ? fallback.color : fallback);
    return color == null ? null : String(color).trim() || null;
  }
  const match = Array.from(colorMap || []).find(entry => {
    if (entry?.pattern instanceof RegExp) {
      entry.pattern.lastIndex = 0;
      return entry.pattern.test(category);
    }
    return entry?.pattern != null && category.includes(String(entry.pattern));
  });
  const color = match?.color ?? match?.border ?? match?.bg;
  return color == null ? null : String(color).trim() || null;
}

function timelineColor(page, colorMap = []) {
  const value = page?.["timeline-color"];
  const explicit = value == null ? null : String(value).trim() || null;
  return explicit || timelineCategoryColor(page?.["timeline-category"], colorMap);
}

function taskDates(task) {
  const found = {};
  const text = String(task.text || "");
  for (const match of text.matchAll(DATE_RE)) {
    const key = { "🛫": "start", "⏳": "scheduled", "📅": "due", "✅": "completion", "➕": "created" }[match[1]];
    found[key] = dateMs(match[2]);
  }
  for (const key of ["start", "scheduled", "due", "completion", "created"])
    found[key] = dateMs(task[key]) ?? found[key] ?? null;
  return found;
}

function cleanTaskText(text) {
  return String(text || "").replace(DATE_RE, " ").replace(/\s{2,}/g, " ").trim();
}

function taskStatus(task) {
  const raw = String(task.status ?? "").toLowerCase();
  if (task.cancelled || raw === "-" || raw === "c" || raw.includes("cancel")) return "cancelled";
  if (task.completed || raw === "x" || raw.includes("done") || raw.includes("complete")) return "completed";
  return "open";
}

function normalizeTask(task, todayMs, project, index) {
  const dates = taskDates(task);
  let start = dates.start ?? dates.scheduled ?? dates.due ?? dates.completion;
  let end = dates.completion ?? dates.due;
  let point = false;
  const status = taskStatus(task);
  const explicitStart = dates.start ?? dates.scheduled;
  if (dates.start == null && dates.scheduled == null && (dates.due != null || dates.completion != null)) point = true;
  if (status === "open" && explicitStart != null && end == null) {
    if (explicitStart <= todayMs) end = todayMs;
    else point = true;
  }
  if (start == null && end != null) { start = end; point = true; }
  if (start != null && end == null) point = true;
  let warning = null;
  if (start != null && end != null && end < start) { end = start; point = true; warning = "End precedes start"; }
  const path = String(task.path || task.link?.path || task.file?.path || "");
  const line = Number(task.line ?? task.position?.start?.line ?? index ?? 0);
  return {
    id: path + ":" + line, kind: "task", label: cleanTaskText(task.text), start, end,
    point, status, project, path, line, dates, warning,
    marker: dates.scheduled != null && dates.scheduled !== start ? dates.scheduled : null,
    originalText: String(task.text || ""), raw: task
  };
}

function compareTasks(a, b) {
  const statusRank = { open: 0, completed: 1, cancelled: 2 };
  const status = (statusRank[a.status] ?? 3) - (statusRank[b.status] ?? 3);
  if (status) return status;
  const aEnd = a.end ?? a.start ?? -Infinity, bEnd = b.end ?? b.start ?? -Infinity;
  if (aEnd !== bEnd) return aEnd > bEnd ? -1 : 1;
  const aStart = a.start ?? Infinity, bStart = b.start ?? Infinity;
  if (aStart !== bStart) return aStart < bStart ? -1 : 1;
  const label = String(a.label || a.displayLabel || "").localeCompare(String(b.label || b.displayLabel || ""), undefined, { sensitivity: "base" });
  if (label) return label;
  const path = String(a.path || "").localeCompare(String(b.path || ""));
  return path || (Number(a.line) || 0) - (Number(b.line) || 0);
}

function childFieldValues(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" && typeof value?.[Symbol.iterator] === "function") return Array.from(value);
  return [value];
}

function childLinkPath(value) {
  if (value == null) return null;
  if (typeof value === "object" && value.path != null) return String(value.path).trim() || null;
  const raw = String(value).trim();
  const wiki = raw.match(/^\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]$/);
  return (wiki ? wiki[1] : raw).trim() || null;
}

function buildProjectHierarchy(projects) {
  const diagnostics = [], byPath = new Map(projects.map(project => [project.path, project]));
  const candidates = new Map();
  for (const parent of projects) {
    for (const childPath of new Set(parent.childPaths || [])) {
      const child = byPath.get(childPath);
      if (!child) continue;
      if (child === parent) { diagnostics.push(parent.path + " — project cannot be its own child"); continue; }
      if (!candidates.has(childPath)) candidates.set(childPath, []);
      candidates.get(childPath).push(parent.path);
    }
  }
  const parentOf = new Map();
  for (const [childPath, parentPaths] of candidates) {
    if (parentPaths.length === 1) parentOf.set(childPath, parentPaths[0]);
    else diagnostics.push(childPath + " — multiple project parents: " + parentPaths.join(", "));
  }
  const state = new Map(), stack = [], cycleNodes = new Set();
  function visit(path) {
    if (state.get(path) === 2) return;
    if (state.get(path) === 1) {
      const at = stack.indexOf(path);
      for (const member of stack.slice(at)) cycleNodes.add(member);
      return;
    }
    state.set(path, 1); stack.push(path);
    const parent = parentOf.get(path); if (parent) visit(parent);
    stack.pop(); state.set(path, 2);
  }
  for (const project of projects) visit(project.path);
  if (cycleNodes.size) {
    diagnostics.push("Project hierarchy cycle: " + Array.from(cycleNodes).join(", "));
    for (const path of cycleNodes) parentOf.delete(path);
  }
  for (const project of projects) project.subprojects = [];
  for (const [childPath, parentPath] of parentOf) byPath.get(parentPath).subprojects.push(byPath.get(childPath));
  return { roots: projects.filter(project => !parentOf.has(project.path)), diagnostics, parentOf };
}

function finalizeProjectTree(project, inheritedColor = null) {
  project.color = project.color ?? inheritedColor;
  for (const child of project.subprojects || []) finalizeProjectTree(child, project.color);
  for (const task of project.tasks || []) task.color = project.color;
  const colorEvents = items => { for (const event of items || []) { event.color = event.color ?? project.color; colorEvents(event.children); } };
  colorEvents(project.events);
  const events = [];
  const collectEvents = items => { for (const event of items || []) { events.push(event); collectEvents(event.children); } };
  collectEvents(project.events);
  const dated = (project.tasks || []).concat(events, project.subprojects || []).filter(item => item.start != null);
  project.start = project.explicitStart ?? (dated.length ? Math.min(...dated.map(item => item.start)) : null);
  project.end = project.explicitEnd ?? (dated.length ? Math.max(...dated.map(item => item.end ?? item.start)) : null);
  project.subprojects.sort(compareTasks);
  project.children = project.subprojects.concat(project.events || [], project.tasks || []);
  return project;
}

function ordinalFromCalendarYear(year) {
  if (!Number.isFinite(year) || year === 0) return null;
  return year > 0 ? year - 1 : year;
}
function calendarYearFromOrdinal(value) { return value >= 0 ? value + 1 : value; }
function formatYearOrdinal(value) {
  const y = calendarYearFromOrdinal(value);
  const abs = Math.abs(y);
  let n;
  if (abs >= 1e9) n = (abs / 1e9).toPrecision(3).replace(/\.0+$/, "") + "B";
  else if (abs >= 1e6) n = (abs / 1e6).toPrecision(3).replace(/\.0+$/, "") + "M";
  else if (abs >= 1e4) n = (abs / 1e3).toPrecision(3).replace(/\.0+$/, "") + "k";
  else n = String(Number(abs.toPrecision(6)));
  return n + (y < 0 ? " BCE" : " CE");
}

function parseEventDateToken(raw, point = false) {
  const original = String(raw), text = point ? original.slice(0, -2) : original;
  if (/^\d{4}-/.test(text)) {
    const parts = text.split("-").map(Number), year = parts[0], month = parts[1], day = parts[2] ?? 1;
    const ms = Date.parse(`${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00Z`);
    const date = new Date(ms);
    if (!Number.isFinite(ms) || date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) return null;
    const yearStart = Date.parse(`${String(year).padStart(4, "0")}-01-01T00:00:00Z`);
    const nextStart = Date.parse(`${String(year + 1).padStart(4, "0")}-01-01T00:00:00Z`);
    return { raw: original, year, ms, ordinal: ordinalFromCalendarYear(year) + (ms - yearStart) / (nextStart - yearStart) };
  }
  const year = Number(text);
  if (!Number.isFinite(year) || year === 0) return null;
  return { raw: original, year, ms: calendarYearDateMs(year), ordinal: ordinalFromCalendarYear(year) };
}

function parseWikiText(text) {
  const raw = String(text || "").replace(/^[-*+]\s+/, "");
  let m = raw.match(WIKI_RANGE_RE), ranged = true, ongoing = false;
  if (!m) { m = raw.match(WIKI_OPEN_RANGE_RE); ongoing = Boolean(m); }
  if (!m) { m = raw.match(WIKI_POINT_RE); ranged = false; }
  if (!m) return null;
  const a = parseEventDateToken(m[1], !ranged), b = ongoing ? parseEventDateToken(String(new Date().getUTCFullYear())) : ranged ? parseEventDateToken(m[2]) : a;
  const start = a?.ordinal, end = b?.ordinal;
  if (start == null || end == null) return { error: "Invalid date or year zero", text: raw };
  const label = m[ongoing ? 2 : ranged ? 3 : 2];
  const fields = { rawStart: a.year, rawEnd: b.year, startDate: a, endDate: b };
  if (start > end) return Object.assign({ label, start, end: start, point: true, warning: "Inverted interval" }, fields);
  return Object.assign({ label, start, end, point: !ranged, ongoing, warning: null }, fields);
}

function looksLikeWikiEvent(text) {
  const raw = String(text || "").replace(/^[-*+]\s+/, "");
  return new RegExp("^\\s*" + DATE_TOKEN + "\\s*–").test(raw) ||
    /^\s*(?:[+-]?\d+(?:e0|E0|e[+-]0)|\d{4}-\d{2}(?:-\d{2})?(?:e0|E0|e[+-]0))\s+/.test(raw);
}

function firstWikiTarget(text) {
  const m = String(text || "").match(/\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/);
  return m ? { path: m[1], label: m[2] || m[1].split("/").pop() } : null;
}

function calendarYearDateMs(year) {
  if (!Number.isFinite(year) || year === 0 || !Number.isInteger(year)) return null;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCMonth(0, 1);
  date.setUTCFullYear(year);
  return date.getTime();
}

function parseMiscEvent(text, todayMs) {
  const parsed = parseWikiText(text);
  if (!parsed || parsed.error) return parsed;
  const start = parsed.startDate.ms;
  const end = parsed.ongoing ? todayMs : parsed.endDate.ms;
  if (start == null || end == null)
    return { error: "Misc timeline events require whole-number calendar years", text: String(text || "") };
  return Object.assign({}, parsed, { start, end });
}

function linearScale(domainStart, domainEnd, rangeStart, rangeEnd) {
  const span = domainEnd - domainStart || 1, pixels = rangeEnd - rangeStart;
  return {
    map: v => rangeStart + (v - domainStart) / span * pixels,
    invert: x => domainStart + (x - rangeStart) / pixels * span
  };
}

function logTransform(value, present) {
  const distance = Math.max(0, present - value);
  return -Math.log1p(distance);
}
function logInverse(value, present) { return present - Math.expm1(-value); }
function logScale(domainStart, domainEnd, rangeStart, rangeEnd, present) {
  const a = logTransform(domainStart, present), b = logTransform(domainEnd, present);
  const base = linearScale(a, b, rangeStart, rangeEnd);
  return { map: v => base.map(logTransform(v, present)), invert: x => logInverse(base.invert(x), present) };
}

function zoomDomain(domain, anchorPx, factor, width, makeScale) {
  const scale = makeScale(domain[0], domain[1], 0, width);
  return [
    scale.invert(anchorPx + (0 - anchorPx) * factor),
    scale.invert(anchorPx + (width - anchorPx) * factor)
  ];
}

function expandedRows(roots, expanded, rootVisible, itemVisible = () => true) {
  const rows = [];
  function add(item, depth) {
    if (depth === 0 && !rootVisible(item)) return;
    if (!itemVisible(item)) return;
    rows.push({ item, depth });
    if (expanded.has(item.id)) for (const child of item.children || []) add(child, depth + 1);
  }
  for (const root of roots) add(root, 0);
  return rows;
}

export { DAY, dateMs, timelineCategoryColor, timelineColor, taskDates, taskStatus, normalizeTask, childFieldValues, childLinkPath, buildProjectHierarchy, finalizeProjectTree, ordinalFromCalendarYear, calendarYearFromOrdinal, formatYearOrdinal, parseWikiText, looksLikeWikiEvent, calendarYearDateMs, parseMiscEvent, linearScale, logTransform, logInverse, logScale, zoomDomain, compareTasks, expandedRows, iso, firstWikiTarget };
