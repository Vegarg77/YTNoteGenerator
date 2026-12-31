const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const cfg = require("./lib/config");
const utils = require("./lib/utils");
const brightdata = require("./lib/brightdata");
const wiki = require("./lib/wiki");
const tags = require("./lib/tags");
const vaultIndex = require("./lib/vault-index");
const termFinder = require("./lib/term-finder");
const { version: APP_VERSION } = require("./package.json");

cfg.loadDotenv();

const PORT = cfg.getPort();
const WEBAPP_DIR = path.join(__dirname, "webapp");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8"
  });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, text) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8"
  });
  res.end(text);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk.toString();
      if (body.length > 5 * 1024 * 1024) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", (err) => reject(err));
  });
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  let relativePath = url.pathname;
  if (relativePath === "/") relativePath = "/webapp/index.html";
  if (relativePath === "/webapp") relativePath = "/webapp/index.html";

  const filePath = path.join(__dirname, relativePath);
  const allowed = filePath.startsWith(WEBAPP_DIR) || filePath === path.join(__dirname, "webapp", "index.html");
  if (!allowed) {
    sendText(res, 404, "Not found");
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendText(res, 404, "Not found");
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(data);
  });
}

// Every folder that can hold a note; lib/vault-index.js widens them to the whole vault.
const { vaultFolders: vaultDirs } = termFinder;

// Term finder routes: "METHOD path" -> handler(appCfg, { query, body, signal }).
const TERM_FINDER_ROUTES = {
  "GET /api/term-finder": (appCfg) => termFinder.listNotes(appCfg),
  "GET /api/term-finder/summary": (appCfg, { query }) => termFinder.getSummary(appCfg, query.get("id")),
  "GET /api/term-finder/note": (appCfg, { query, signal }) => termFinder.reviewNote(appCfg, query.get("id"), signal),
  "POST /api/term-finder/names": (appCfg, { body }) => termFinder.saveScan(appCfg, body.id, body.names),
  "POST /api/term-finder/aliases": (appCfg, { body, signal }) => termFinder.aliasesForPairs(body.pairs, signal),
  "POST /api/term-finder/wordings": (appCfg, { body, signal }) => termFinder.addWordings(appCfg, body, signal),
  "POST /api/term-finder/done": (appCfg, { body }) => termFinder.finishNote(body.id, body),
  "POST /api/term-finder/reset": (appCfg) => termFinder.resetScans(appCfg),
  "POST /api/term-finder/queue-remove": (appCfg, { body }) => termFinder.removeFromQueue(body.keys)
};

// Dictionary and business saves run one at a time, so two jobs for the same article can't
// both find the vault empty and both write.
let termSaves = Promise.resolve();
function inTermSaveOrder(task) {
  const run = termSaves.then(task);
  termSaves = run.catch(() => {});
  return run;
}

const { SNAPSHOT_MAX_RETRIES, SNAPSHOT_RETRY_INTERVAL_MS, SNAPSHOT_RETRY_GRACE_MS } = cfg;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === "/api/transcript") {
    if (req.method !== "GET") {
      sendText(res, 405, "Method not allowed");
      return;
    }

    const rawUrl = url.searchParams.get("url");
    const videoId = url.searchParams.get("videoId") || (rawUrl ? utils.parseVideoId(rawUrl) : null);
    if (!videoId) {
      sendText(res, 400, "Missing or invalid videoId/url");
      return;
    }

    const ctrl = new AbortController();
    const retryBudget = SNAPSHOT_MAX_RETRIES * (SNAPSHOT_RETRY_INTERVAL_MS + SNAPSHOT_RETRY_GRACE_MS);
    const timer = setTimeout(() => ctrl.abort(), cfg.getConfig().BRIGHT_DATA_TIMEOUT_MS + retryBudget + 5000);

    try {
      const { text, source, metadata } = await brightdata.fetchTranscriptBundle(videoId, rawUrl, ctrl.signal);
      sendJson(res, 200, {
        videoId,
        source,
        transcript: text,
        metadata: {
          title: metadata?.title || "",
          channel: metadata?.channel || "",
          publishedDate: metadata?.publishedDate || "",
          url: rawUrl || metadata?.url || `https://www.youtube.com/watch?v=${videoId}`
        }
      });
    } catch (err) {
      sendText(res, 502, `Transcript fetch failed: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
    return;
  }

  if (url.pathname === "/api/save-note") {
    if (req.method !== "POST") {
      sendText(res, 405, "Method not allowed");
      return;
    }

    try {
      const payload = await readJsonBody(req);
      const markdown = typeof payload?.markdown === "string" ? payload.markdown : "";
      const noteTitle = typeof payload?.noteTitle === "string" && payload.noteTitle.trim()
        ? payload.noteTitle
        : (typeof payload?.videoTitle === "string" ? payload.videoTitle : "");
      const noteType = typeof payload?.noteType === "string" ? payload.noteType : "video";

      if (!markdown.trim()) {
        sendText(res, 400, "Missing markdown content");
        return;
      }

      const appCfg = cfg.getConfig();
      const destinationDir = noteType === "dictionary"
        ? appCfg.OBSIDIAN_DICTIONARY_DIR
        : noteType === "business"
          ? appCfg.OBSIDIAN_BUSINESS_DIR
          : appCfg.OBSIDIAN_NOTE_DIR;
      const fileName = utils.sanitizeObsidianFileName(noteTitle);
      const isTerm = noteType === "dictionary" || noteType === "business";

      const write = async () => {
        await fs.promises.mkdir(destinationDir, { recursive: true });
        const filePath = await utils.resolveUniqueFilePath(destinationDir, fileName);
        await fs.promises.writeFile(filePath, markdown, "utf8");
        if (isTerm) vaultIndex.rememberSavedNote(filePath, markdown);
        const saved = { saved: true, fileName: path.basename(filePath) };
        if (noteType === "video" && Array.isArray(payload?.names)) {
          // The note is safe either way; without its names the finder just scans it later.
          try {
            await termFinder.saveNamesForMarkdown(markdown, payload.names);
          } catch (err) {
            saved.namesError = err.message;
          }
        }
        return saved;
      };

      // The page checks before it spends an AI call; this second check covers a note that
      // appeared while the article was being summarized. allowDuplicate = "Generate anyway".
      const result = !isTerm || payload?.allowDuplicate === true
        ? await write()
        : await inTermSaveOrder(async () => {
          const sourceUrl = typeof payload?.sourceUrl === "string" ? payload.sourceUrl : "";
          const match = await vaultIndex.findExistingNote(vaultDirs(appCfg), { names: [noteTitle], url: sourceUrl });
          return match ? { saved: false, existing: vaultIndex.describeMatch(match) } : write();
        });
      sendJson(res, 200, result);
    } catch (err) {
      sendText(res, 500, `Failed to save note: ${err.message}`);
    }
    return;
  }

  if (url.pathname === "/api/term-finder" || url.pathname.startsWith("/api/term-finder/")) {
    const handler = TERM_FINDER_ROUTES[`${req.method} ${url.pathname}`];
    if (!handler) {
      sendText(res, 404, "Not found");
      return;
    }
    // One note can need several Wikipedia requests (20 titles each, plus searches).
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000);
    try {
      const body = req.method === "POST" ? await readJsonBody(req) || {} : {};
      sendJson(res, 200, await handler(cfg.getConfig(), { query: url.searchParams, body, signal: ctrl.signal }));
    } catch (err) {
      sendText(res, 500, err?.name === "AbortError" ? "Wikipedia took too long to answer" : err.message);
    } finally {
      clearTimeout(timer);
    }
    return;
  }

  if (url.pathname === "/api/existing-note") {
    if (req.method !== "POST") {
      sendText(res, 405, "Method not allowed");
      return;
    }
    try {
      const payload = await readJsonBody(req);
      const names = (Array.isArray(payload?.names) ? payload.names : []).filter((n) => typeof n === "string");
      const articleUrl = typeof payload?.url === "string" ? payload.url : "";
      const match = await vaultIndex.findExistingNote(vaultDirs(cfg.getConfig()), { names, url: articleUrl });
      sendJson(res, 200, { existing: vaultIndex.describeMatch(match) });
    } catch (err) {
      sendText(res, 500, `Vault check failed: ${err.message}`);
    }
    return;
  }

  if (url.pathname === "/api/wikipedia-suggest") {
    if (req.method !== "GET") {
      sendText(res, 405, "Method not allowed");
      return;
    }

    const query = utils.asTrimmedString(url.searchParams.get("q"));
    if (query.length < 2) {
      sendJson(res, 200, { suggestions: [] });
      return;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const suggestions = await wiki.getWikipediaSuggestions(query, ctrl.signal);
      sendJson(res, 200, { suggestions });
    } catch (err) {
      sendText(res, 502, `Wikipedia suggestions failed: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
    return;
  }

  if (url.pathname === "/api/wikipedia-page") {
    if (req.method !== "GET") {
      sendText(res, 405, "Method not allowed");
      return;
    }

    const title = utils.asTrimmedString(url.searchParams.get("title"));
    const articleUrlParam = utils.asTrimmedString(url.searchParams.get("url"));
    if (!title && !articleUrlParam) {
      sendText(res, 400, "Missing title or url query param");
      return;
    }
    if (articleUrlParam) {
      try {
        utils.validateWikipediaArticleUrl(articleUrlParam);
      } catch (err) {
        sendText(res, 400, err.message);
        return;
      }
    }

    // One synchronous MediaWiki API call (no Bright Data snapshot to trigger and poll), so
    // the budget is a single HTTP round trip — configurable, since TextExtracts is slow on
    // very long articles.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), cfg.getConfig().WIKI_API_TIMEOUT_MS);
    try {
      // kind=business: a company for a business note, which also reads its infobox names.
      const business = url.searchParams.get("kind") === "business";
      const page = await wiki.getWikipediaPage(title, ctrl.signal, articleUrlParam, { business });
      sendJson(res, 200, page);
    } catch (err) {
      sendText(res, 502, `Wikipedia page lookup failed: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
    return;
  }

  if (url.pathname === "/api/tags") {
    if (req.method !== "GET") {
      sendText(res, 405, "Method not allowed");
      return;
    }
    try {
      const appCfg = cfg.getConfig();
      const refresh = url.searchParams.get("refresh") === "1";
      const pool = await tags.getTagPool(appCfg.OBSIDIAN_VAULT_DIR, appCfg.TAG_EXCLUDE, { refresh });
      const defs = await tags.readTagDefinitions(appCfg.TAG_DEFINITIONS_FILE, appCfg.OBSIDIAN_VAULT_DIR);
      sendJson(res, 200, {
        ...pool,
        definitions: defs.definitions,
        definitionsFile: defs.file,
        ...(defs.error ? { definitionsError: defs.error } : {}),
      });
    } catch (err) {
      sendText(res, 500, `Tag scan failed: ${err.message}`);
    }
    return;
  }

  if (url.pathname === "/api/settings") {
    if (req.method === "GET") {
      cfg.reloadEnv();
      const appCfg = cfg.getConfig();
      sendJson(res, 200, {
        version: APP_VERSION,
        OBSIDIAN_NOTE_DIR: appCfg.OBSIDIAN_NOTE_DIR,
        OBSIDIAN_DICTIONARY_DIR: appCfg.OBSIDIAN_DICTIONARY_DIR,
        OBSIDIAN_BUSINESS_DIR: appCfg.OBSIDIAN_BUSINESS_DIR,
        OBSIDIAN_VAULT_DIR: appCfg.OBSIDIAN_VAULT_DIR,
        TAG_EXCLUDE: appCfg.TAG_EXCLUDE,
        TAG_DEFINITIONS_FILE: appCfg.TAG_DEFINITIONS_FILE,
        OPENAI_API_KEY: appCfg.OPENAI_API_KEY,
        OPENAI_MODEL: appCfg.OPENAI_MODEL,
        OPENAI_BASE_URL: appCfg.OPENAI_BASE_URL,
        BRIGHT_DATA_API_TOKEN: appCfg.BRIGHT_DATA_API_TOKEN,
        BRIGHT_DATA_TIMEOUT_MS: appCfg.BRIGHT_DATA_TIMEOUT_MS,
      });
      return;
    }

    if (req.method === "POST") {
      try {
        const payload = await readJsonBody(req);
        const allowedKeys = [
          "OBSIDIAN_NOTE_DIR", "OBSIDIAN_DICTIONARY_DIR", "OBSIDIAN_BUSINESS_DIR",
          "OBSIDIAN_VAULT_DIR", "TAG_EXCLUDE", "TAG_DEFINITIONS_FILE",
          "OPENAI_API_KEY", "OPENAI_MODEL", "OPENAI_BASE_URL",
          "BRIGHT_DATA_API_TOKEN", "BRIGHT_DATA_TIMEOUT_MS"
        ];
        const updates = {};
        for (const key of allowedKeys) {
          if (!(key in payload)) continue;
          const val = String(payload[key]).trim();
          if (key === "BRIGHT_DATA_TIMEOUT_MS") {
            const ms = Number(val);
            if (!Number.isFinite(ms) || ms < 5000 || ms > 600000) {
              sendText(res, 400, "BRIGHT_DATA_TIMEOUT_MS must be between 5000 and 600000");
              return;
            }
            updates[key] = String(ms);
          } else {
            updates[key] = val;
          }
        }
        cfg.writeEnvFile(updates);
        cfg.reloadEnv();
        const appCfg = cfg.getConfig();
        sendJson(res, 200, {
          saved: true,
          OBSIDIAN_NOTE_DIR: appCfg.OBSIDIAN_NOTE_DIR,
          OBSIDIAN_DICTIONARY_DIR: appCfg.OBSIDIAN_DICTIONARY_DIR,
          OBSIDIAN_BUSINESS_DIR: appCfg.OBSIDIAN_BUSINESS_DIR,
          OBSIDIAN_VAULT_DIR: appCfg.OBSIDIAN_VAULT_DIR,
          TAG_EXCLUDE: appCfg.TAG_EXCLUDE,
          TAG_DEFINITIONS_FILE: appCfg.TAG_DEFINITIONS_FILE,
          OPENAI_API_KEY: appCfg.OPENAI_API_KEY,
          OPENAI_MODEL: appCfg.OPENAI_MODEL,
          OPENAI_BASE_URL: appCfg.OPENAI_BASE_URL,
          BRIGHT_DATA_API_TOKEN: appCfg.BRIGHT_DATA_API_TOKEN,
          BRIGHT_DATA_TIMEOUT_MS: appCfg.BRIGHT_DATA_TIMEOUT_MS,
        });
      } catch (err) {
        sendText(res, 500, `Failed to save settings: ${err.message}`);
      }
      return;
    }

    sendText(res, 405, "Method not allowed");
    return;
  }

  serveStatic(req, res);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`YTNoteGenerator server running on http://localhost:${PORT}`);
});

// Never die silently. Node kills the process on unhandled rejections/exceptions by
// default, which surfaces in the browser only as "Failed to fetch" on every endpoint —
// undebuggable from the UI. Log loudly with a stack and keep serving; a personal tool
// is better degraded-but-observable than dead.
process.on("uncaughtException", (err) => {
  console.error(`[FATAL uncaughtException] ${err?.stack || err}`);
});
process.on("unhandledRejection", (reason) => {
  console.error(`[FATAL unhandledRejection] ${reason?.stack || reason}`);
});
