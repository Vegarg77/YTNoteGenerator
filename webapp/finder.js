// Term finder tab: scan unsorted notes for proper nouns, read one summary at a time with its
// candidates beside it, and generate the picked terms together. Loaded after app.js and uses
// its helpers (el, openaiText, withTimeout, runWikipediaItems). Matching, Wikipedia lookups
// and saved state are on the server (lib/term-finder.js).
window.YTNGFinder = (function () {
  const { buildNameMessages, parseNames, plainSummary, markTerms, termLook } = window.YTNGTerms;
  const { shortTitle } = window.YTNGLinkNames;

  const SCAN_WORKERS = 8;
  const MAX_FAILURES_IN_A_ROW = 5; // a bad key or an outage: stop instead of failing 500 times

  let state = { folder: "", notes: [], queue: [], skipped: [] };
  let currentId = "";
  let current = null; // the open note's review, with `picked` on each candidate
  let openRequest = 0;
  let scan = null; // { ctrl } while a scan runs
  let generating = false;
  let resetting = false;
  const later = new Set(); // "Come back later", until the page is reloaded
  const reviews = new Map(); // id -> promise of a review (the next note is fetched early)

  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  async function api(method, path, body, signal) {
    const resp = await fetch(`/api/term-finder${path}`, {
      method,
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {})
    });
    if (!resp.ok) throw new Error(await resp.text());
    return resp.json();
  }

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---- overview ----

  const unread = () => state.notes.filter((n) => n.scanned && !n.read);
  const unscanned = () => state.notes.filter((n) => !n.scanned);

  async function refresh() {
    try {
      state = await api("GET", "");
    } catch (err) {
      el("finderCounts").textContent = err.message;
      el("finderCounts").classList.add("err");
      el("finderScan").disabled = true;
      return;
    }
    el("finderCounts").classList.remove("err");
    render();
  }

  function render() {
    renderCounts();
    renderQueue();
    renderPicker();
    const ids = new Set(state.notes.filter((n) => n.scanned).map((n) => n.id));
    if (!ids.has(currentId)) openNote(nextUnread());
    showReader();
  }

  function renderCounts() {
    const toScan = unscanned().length;
    el("finderCounts").textContent = state.notes.length
      ? `${plural(state.notes.length, "video note")} in ${state.folder}: ${toScan} not scanned, ` +
        `${unread().length} to read, ${state.notes.length - toScan - unread().length} read`
      : `No video notes in ${state.folder}. The finder reads the Video Notes Path from Settings.`;
    el("finderScan").disabled = Boolean(scan) || resetting || !toScan;
    el("finderScan").textContent = scan ? "Scanning…" : "Scan";
    el("finderStop").hidden = !scan;
    el("finderReset").disabled = Boolean(scan) || resetting || toScan === state.notes.length;
  }

  function renderQueue() {
    const holder = el("finderQueue");
    holder.innerHTML = "";
    if (!state.queue.length) holder.appendChild(make("span", "muted", "None yet. They stay here until you generate them."));
    for (const item of state.queue) {
      const title = shortTitle(item.short, item.title) || item.title;
      const chip = make("span", "chip", item.type === "business" ? `${title} (business)` : title);
      const remove = make("button", "chip-remove", "×");
      remove.type = "button";
      remove.disabled = generating;
      remove.setAttribute("aria-label", `Remove ${item.title}`);
      remove.addEventListener("click", () => removeQueued([item.key]).catch(showError));
      chip.appendChild(remove);
      holder.appendChild(chip);
    }
    el("finderGenerate").disabled = generating || !state.queue.length;
    el("finderGenerate").textContent = generating
      ? "Generating…"
      : state.queue.length ? `Generate ${plural(state.queue.length, "note")}` : "Generate notes";
  }

  function renderPicker() {
    const pick = el("finderPick");
    pick.innerHTML = "";
    for (const [label, notes] of [["To read", unread()], ["Read", state.notes.filter((n) => n.read)]]) {
      if (!notes.length) continue;
      const group = document.createElement("optgroup");
      group.label = `${label} (${notes.length})`;
      for (const note of notes) {
        const option = make("option", "", note.title);
        option.value = note.id;
        group.appendChild(option);
      }
      pick.appendChild(group);
    }
    pick.value = currentId;
  }

  function showReader() {
    el("finderReader").hidden = activeTab !== "finder" || !currentId;
  }

  function showError(err) {
    inputErr.textContent = err?.message || "Something went wrong.";
  }

  // ---- scanning ----

  // One short AI call for one note. Retried once; the second failure is reported by name.
  async function scanNote(note, { apiKey, model, signal }) {
    const { summary } = await api("GET", `/summary?id=${encodeURIComponent(note.id)}`, null, signal);
    const messages = buildNameMessages({ title: note.title, summary });
    const ask = async () => parseNames(
      await withTimeout((s) => openaiText({ apiKey, model, messages, temperature: 0, signal: s }), 120000, "LLM (proper nouns)", signal),
      summary
    );
    let names;
    try {
      names = await ask();
    } catch (err) {
      if (signal.aborted) throw err;
      names = await ask();
    }
    return (await api("POST", "/names", { id: note.id, names }, signal)).names;
  }

  async function runScan() {
    if (scan || resetting) return;
    inputErr.textContent = "";
    const apiKey = (appSettings.OPENAI_API_KEY || "").trim();
    const model = (appSettings.OPENAI_MODEL || "").trim();
    if (!apiKey) {
      inputErr.textContent = "Please set your OpenAI API key in Settings (gear icon).";
      return;
    }
    // 1 when the page is still an older one, with a choice that is gone
    const todo = unscanned().slice(0, Number(el("finderScanCount").value) || 1);
    if (!todo.length) return;

    const ctrl = new AbortController();
    scan = { ctrl };
    el("finderScanErrors").innerHTML = "";
    let next = 0;
    let done = 0;
    let failed = 0;
    let inARow = 0;
    let firstSettled = false;
    let stoppedBy = "";
    const progress = () => {
      el("finderScanStatus").textContent = `Scanned ${done} of ${todo.length}${failed ? `, ${failed} failed` : ""}`;
    };
    progress();
    renderCounts();

    const worker = async () => {
      while (next < todo.length && !ctrl.signal.aborted) {
        const note = todo[next];
        next += 1;
        try {
          note.names = await scanNote(note, { apiKey, model, signal: ctrl.signal });
          note.scanned = true;
          done += 1;
          inARow = 0;
          renderCounts();
        } catch (err) {
          if (ctrl.signal.aborted) return;
          failed += 1;
          inARow += 1;
          el("finderScanErrors").appendChild(make("li", "", `${note.title}: ${err?.message || "failed"}`));
          if (inARow >= MAX_FAILURES_IN_A_ROW) {
            stoppedBy = ` Stopped: ${MAX_FAILURES_IN_A_ROW} notes in a row failed.`;
            ctrl.abort();
          }
        }
        // Start reading while the rest is scanned, from the first note in the list and not
        // from whichever answer came back first.
        if (note === todo[0]) firstSettled = true;
        if (firstSettled && !currentId) render();
        progress();
      }
    };
    await Promise.all(Array.from({ length: Math.min(SCAN_WORKERS, todo.length) }, worker));

    scan = null;
    el("finderScanStatus").textContent += stoppedBy || (ctrl.signal.aborted ? ". Stopped." : ". Done.");
    if (failed) el("finderScanStatus").textContent += " Notes that failed stay unscanned; scan again to retry them.";
    await refresh();
  }

  // Every scan cost an AI call, so a stray click only opens the question. Changes no note.
  async function resetScans() {
    const count = state.notes.length - unscanned().length;
    if (scan || resetting || !count) return;
    const picks = state.queue.length;
    if (!window.confirm(
      `Reset the scans of ${plural(count, "note")}?\n\n` +
      `${count === 1 ? "It goes" : "They go"} back to not scanned and not read. Scanning again takes one short AI call per note.\n\n` +
      `Your vault isn't changed${picks ? `, and ${picks === 1 ? "the picked term stays" : `the ${picks} picked terms stay`} in the list` : ""}.`
    )) return;
    inputErr.textContent = "";
    resetting = true;
    renderCounts();
    try {
      const { reset } = await api("POST", "/reset", {});
      reviews.clear();
      later.clear();
      openNote("");
      el("finderScanErrors").innerHTML = "";
      el("finderScanStatus").textContent = `Reset ${plural(reset, "note")}.`;
    } finally {
      resetting = false;
      await refresh();
    }
  }

  // ---- reading ----

  function nextUnread(afterId = "") {
    const list = unread();
    const at = state.notes.findIndex((n) => n.id === afterId);
    const order = [...list.filter((n) => state.notes.indexOf(n) > at), ...list.filter((n) => state.notes.indexOf(n) <= at)];
    return (order.find((n) => n.id !== afterId && !later.has(n.id)) || order.find((n) => n.id !== afterId))?.id || "";
  }

  function fetchReview(id) {
    if (!reviews.has(id)) {
      const promise = api("GET", `/note?id=${encodeURIComponent(id)}`);
      promise.catch(() => reviews.delete(id)); // a failed lookup can be tried again
      reviews.set(id, promise);
    }
    return reviews.get(id);
  }

  async function openNote(id) {
    const request = ++openRequest;
    currentId = id;
    current = null;
    showReader();
    if (!id) return;
    const note = state.notes.find((n) => n.id === id);
    el("finderPick").value = id;
    el("finderTitle").textContent = note?.title || "";
    el("finderMeta").textContent = "";
    el("finderSummary").innerHTML = "";
    el("finderRest").textContent = "";
    el("finderCandidates").innerHTML = "";
    el("finderCandidates").appendChild(make("p", "muted", "Looking the names up on Wikipedia…"));
    renderDone();

    let review;
    try {
      review = await fetchReview(id);
    } catch (err) {
      if (request !== openRequest) return;
      const holder = el("finderCandidates");
      holder.innerHTML = "";
      holder.appendChild(make("p", "err", `Couldn't load this note: ${err.message}`));
      const retry = make("button", "btn ghost", "Try again");
      retry.type = "button";
      retry.addEventListener("click", () => openNote(id));
      holder.appendChild(retry);
      return;
    }
    if (request !== openRequest) return;

    const queued = new Set(state.queue.map((item) => item.key));
    const skipped = new Set(state.skipped);
    current = {
      ...review,
      queued: review.candidates.filter((c) => queued.has(c.key)),
      candidates: review.candidates.filter((c) => !queued.has(c.key)).map((c) => {
        // Only a sure match starts checked: the article itself, not a search guess, not a
        // name some other note goes by, and not a term that was unchecked before.
        const offered = c.match === "exact" && !c.similar && !skipped.has(c.key);
        return { ...c, skippedBefore: skipped.has(c.key), choice: null, offered, picked: offered };
      }),
      // Checked only when the note itself says it is about that article.
      wordings: review.have.filter((h) => h.alias).map((h) => ({ ...h, picked: h.sure }))
    };
    el("finderMeta").textContent = [review.date, review.channel, note?.read ? "read" : ""].filter(Boolean).join(" · ");
    renderSummary();
    renderCandidates();
    renderRest();
    renderDone();
    const upcoming = nextUnread(id);
    if (upcoming) fetchReview(upcoming).catch(() => {});
  }

  // The names beside the summary, highlighted wherever the summary has them. Each term has a
  // look of its own, given out in reading order, and the lists wear the same. A name that has
  // a note and nothing to add to it stays plain, and so does "Ford" inside "Ford Galaxie".
  function renderSummary() {
    const terms = [
      ...current.candidates.map((c) => c.names),
      ...current.queued.map((c) => c.names),
      ...current.wordings.map((h) => [h.name]),
      ...current.missing.map((name) => [name])
    ];
    const shown = terms.length;
    terms.push(...current.have.filter((h) => !h.alias).map((h) => [h.name]));
    const blocks = plainSummary(current.summary).split(/\n+/).filter((b) => b.trim()).map((b) => b.replace(/^#{1,6}\s+/, ""));
    const looks = new Map(); // term -> n
    const draw = (parts) => parts.map((part) => {
      if (part.term < 0 || part.term >= shown) return part.text;
      if (!looks.has(part.term)) looks.set(part.term, looks.size);
      const mark = highlight(make("mark"), looks.get(part.term));
      mark.append(...(part.parts ? draw(part.parts) : [part.text]));
      return mark;
    });
    const holder = el("finderSummary");
    holder.innerHTML = "";
    for (const parts of markTerms(blocks, terms)) {
      const p = make("p");
      p.append(...draw(parts));
      holder.appendChild(p);
    }
    current.looks = new Map(terms.flatMap((names, i) => (looks.has(i) ? names.map((name) => [name, looks.get(i)]) : [])));
  }

  function highlight(mark, n) {
    const { hue, style } = termLook(n);
    mark.className = `term term-${style}`;
    mark.style.setProperty("--hue", hue);
    mark.dataset.term = n;
    return mark;
  }

  // `text` in the look `name` has in the summary; plain when the summary doesn't have it.
  function termLabel(name, text = name) {
    return current.looks.has(name) ? highlight(make("mark", "", text), current.looks.get(name)) : text;
  }

  // Pointing at a term, on either side, leaves only its own places highlighted.
  function pointAt(event) {
    const n = event.type === "pointerover" ? event.target.closest?.("mark.term")?.dataset.term : undefined;
    el("finderSummary").classList.toggle("pointing", n !== undefined);
    for (const mark of el("finderSummary").querySelectorAll("mark.term")) mark.classList.toggle("on", mark.dataset.term === n);
  }

  function candidateRow(c, index) {
    const row = make("div", "candidate");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = `finderCand${index}`;
    box.checked = c.picked;
    box.disabled = c.match === "choice" && !c.choice;
    row.appendChild(box);

    const main = make("div", "candidate-main");
    const label = make("label", "candidate-name");
    label.append(termLabel(c.name));
    label.htmlFor = box.id;
    main.appendChild(label);
    if (c.title.toLowerCase() !== c.name.toLowerCase()) main.appendChild(make("span", "candidate-article", `→ ${shortTitle(c.short, c.title) || c.title}`));
    for (const text of [
      c.match === "guess" ? "best guess" : "",
      c.similar ? `you have "${c.similar}"` : "",
      c.skippedBefore ? "unchecked before" : ""
    ]) if (text) main.appendChild(make("span", "badge candidate-badge", text));

    if (c.match === "choice") {
      const choose = document.createElement("select");
      choose.setAttribute("aria-label", `Which ${c.name}?`);
      choose.appendChild(new Option("Several articles share this name: choose one", ""));
      c.options.forEach((o) => choose.appendChild(new Option(o.description ? `${o.title}: ${o.description}` : o.title, o.key)));
      choose.value = c.choice?.key || "";
      choose.addEventListener("change", () => {
        c.choice = c.options.find((o) => o.key === choose.value) || null;
        c.picked = Boolean(c.choice);
        box.disabled = !c.choice;
        box.checked = c.picked;
        renderDone();
      });
      main.appendChild(choose);
    } else {
      const about = make("div", "candidate-about");
      if (c.description) about.appendChild(make("strong", "", c.description));
      if (c.sectionOf) about.append(c.description ? " " : "", `(a section of ${c.sectionOf})`);
      if (c.extract) about.append(about.childNodes.length ? ". " : "", c.extract);
      const link = make("a", "", "Wikipedia");
      link.href = c.url;
      link.target = "_blank";
      link.rel = "noreferrer";
      about.append(" ", link);
      main.appendChild(about);
    }
    row.appendChild(main);

    const type = document.createElement("select");
    type.className = "candidate-type";
    type.setAttribute("aria-label", `Note type for ${c.name}`);
    type.append(new Option("Term", "term"), new Option("Business", "business"));
    type.value = c.type;
    type.addEventListener("change", () => { c.type = type.value; });
    row.appendChild(type);

    box.addEventListener("change", () => {
      c.picked = box.checked;
      renderDone();
    });
    return row;
  }

  function renderCandidates() {
    const holder = el("finderCandidates");
    holder.innerHTML = "";
    if (!current.candidates.length) holder.appendChild(make("p", "muted", "No proper nouns here need a note."));
    current.candidates.forEach((c, index) => holder.appendChild(candidateRow(c, index)));
    if (!current.wordings.length) return;
    holder.appendChild(make("h3", "finder-subhead", "Add as an alias to a note you have"));
    current.wordings.forEach((h, index) => holder.appendChild(wordingRow(h, index)));
  }

  function wordingRow(h, index) {
    const row = make("div", "candidate");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = `finderWording${index}`;
    box.checked = h.picked;
    box.addEventListener("change", () => {
      h.picked = box.checked;
      renderDone();
    });
    const main = make("div", "candidate-main");
    const label = make("label", "candidate-name");
    label.append(termLabel(h.name, h.alias));
    label.htmlFor = box.id;
    main.append(label, make("span", "candidate-article", `→ ${h.note}`));
    if (!h.sure) main.appendChild(make("span", "badge candidate-badge", "same title, check it"));
    row.append(box, main);
    return row;
  }

  // The other names in the summary. Those that have a note already are not mentioned.
  function renderRest() {
    const holder = el("finderRest");
    holder.innerHTML = "";
    const line = (label, items) => {
      if (!items.length) return;
      const p = make("p", "", `${label} (${items.length}): `);
      items.forEach((name, i) => p.append(i ? ", " : "", termLabel(name)));
      holder.appendChild(p);
    };
    line("Already picked", current.queued.map((c) => c.name));
    line("No Wikipedia article", current.missing);
  }

  function renderDone() {
    const btn = el("finderDone");
    const count = current ? current.candidates.filter((c) => c.picked).length : 0;
    btn.disabled = !current;
    const aliases = current ? current.wordings.filter((h) => h.picked).length : 0;
    const steps = [
      count ? `pick ${plural(count, "term")}` : "",
      aliases ? `add ${aliases} alias${aliases === 1 ? "" : "es"}` : ""
    ].filter(Boolean).join(", ");
    btn.textContent = steps ? `${steps[0].toUpperCase()}${steps.slice(1)} & next note` : "Done with this note & next";
  }

  async function finishCurrent() {
    if (!current) return;
    const id = currentId;
    const review = current;
    el("finderDone").disabled = true;
    inputErr.textContent = "";
    const picked = review.candidates.filter((c) => c.picked);
    try {
      const saved = await api("POST", "/done", {
        id,
        add: picked.map((c) => ({ title: (c.choice || c).title, url: (c.choice || c).url, type: c.type, aliases: c.aliases, short: (c.choice || c).short })),
        also: review.queued.map((c) => ({ key: c.key, aliases: c.aliases, short: c.short })),
        skip: review.candidates.filter((c) => c.offered && !c.picked).map((c) => c.key)
      });
      state = { ...state, ...saved };
    } catch (err) {
      showError(err);
      renderDone();
      return;
    }
    const wordings = review.wordings.filter((h) => h.picked).map((h) => h.name);
    if (wordings.length) addWordings({ id, names: wordings });
    const upcoming = nextUnread(id);
    const note = state.notes.find((n) => n.id === id);
    if (note) note.read = true;
    renderCounts();
    renderQueue();
    renderPicker();
    openNote(upcoming);
    el("finderReader").scrollIntoView({ block: "start" });
  }

  // Runs beside the reading: the server waits when one of the notes is being edited.
  let adding = 0;
  let addedLines = [];
  async function addWordings(body) {
    if (!adding) addedLines = [];
    adding += 1;
    showAdded();
    try {
      const { added, failed } = await api("POST", "/wordings", body);
      for (const a of added) addedLines.push(`Added to ${a.note}: ${a.aliases.join(", ")}`);
      for (const f of failed) addedLines.push(`Not added to ${f.note}: ${f.aliases.join(", ")} (${f.reason}).${body.id ? " Choose the video under Read to try again." : ""}`);
    } catch (err) {
      addedLines.push(`Aliases not added: ${err.message}`);
    }
    if (body.id) reviews.delete(body.id); // open it again to see what is still missing
    adding -= 1;
    showAdded();
  }

  function showAdded() {
    const holder = el("finderAdded");
    holder.innerHTML = "";
    for (const line of addedLines) holder.appendChild(make("p", line.startsWith("Added") ? "" : "err", line));
    if (adding) holder.appendChild(make("p", "", "Adding aliases to your notes…"));
  }

  // ---- generating ----

  async function removeQueued(keys) {
    state = { ...state, ...await api("POST", "/queue-remove", { keys }) };
    renderQueue();
    // a term of the open note is a candidate again
    if (current?.queued.some((c) => keys.includes(c.key))) openNote(currentId);
  }

  async function generate() {
    if (generating || !state.queue.length) return;
    generating = true;
    renderQueue();
    try {
      const items = state.queue.map((item) => ({
        entry: { title: item.title, url: item.url, queueKey: item.key, aliases: item.aliases, short: item.short },
        itemType: item.type === "business" ? "business" : "dictionary"
      }));
      const results = await runWikipediaItems(items) || [];
      // Saved, or found in the vault: off the list. Failed, cancelled or unsaved: still on it.
      const finished = results
        .filter(({ result }) => result.status === "fulfilled" && (result.value.existing || result.value.saveResult))
        .map(({ entry }) => entry.queueKey);
      if (finished.length) state = { ...state, ...await api("POST", "/queue-remove", { keys: finished }) };
      // A term that turned out to have a note: that note gets the wordings instead.
      const terms = results
        .filter(({ entry, result }) => result.status === "fulfilled" && result.value.existing && entry.aliases?.length)
        .map(({ entry }) => ({ url: entry.url, aliases: entry.aliases }));
      if (terms.length) addWordings({ terms });
      reviews.clear(); // the vault has new notes: look again at what still needs one
    } catch (err) {
      showError(err);
    } finally {
      generating = false;
      renderQueue();
    }
  }

  el("finderReader").addEventListener("pointerover", pointAt);
  el("finderReader").addEventListener("pointerleave", pointAt);
  el("finderScan").addEventListener("click", () => runScan().catch(showError));
  el("finderStop").addEventListener("click", () => scan?.ctrl.abort());
  el("finderReset").addEventListener("click", () => resetScans().catch(showError));
  el("finderGenerate").addEventListener("click", generate);
  el("finderDone").addEventListener("click", finishCurrent);
  el("finderLater").addEventListener("click", () => {
    later.add(currentId);
    openNote(nextUnread(currentId));
  });
  el("finderPick").addEventListener("change", () => openNote(el("finderPick").value));

  return {
    onTab(active) {
      if (active && !scan) refresh();
      showReader();
    }
  };
})();
