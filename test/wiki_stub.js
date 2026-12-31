// Answers English Wikipedia API requests from a small made-up set. Used in-process
// (global.fetch = wikiFetch) and preloaded into the server ("node -r").
const ARTICLES = {
  "Boeing": "American aerospace company",
  "Airbus": "European aerospace corporation",
  "Mercury (planet)": "First planet from the Sun",
  "Mercury (automobile)": "Defunct American car brand",
  "Mercury": null, // disambiguation page
  "Visa Inc.": "American payment card company",
  "Business telephone system": "Telephone system used in business environments",
  "Seattle": "City in Washington",
  "Colonia del Sacramento": "City in Uruguay",
  "Colonia": null,
  "Damen Group": "Dutch shipbuilder",
  "Damen": null,
  "Lyndon B. Johnson": "President of the United States from 1963 to 1969",
  "Johnson": null,
  "Stanford University": "University in California",
  "National Science Foundation Network": "Network from 1985 to 1995",
  "Cisco": "American technology company"
};
const REDIRECTS = {
  "Stanford": { to: "Stanford University" },
  "NSFNET": { to: "National Science Foundation Network" },
  "Cisco Systems": { to: "Cisco" },
  "Boeing Company": { to: "Boeing" },
  "Private branch exchange": { to: "Business telephone system", tofragment: "Private branch exchange" }
};
const requests = [];

function page(title) {
  const fullurl = `https://en.wikipedia.org/wiki/${title.replace(/ /g, "_")}`;
  if (!(title in ARTICLES)) return { title, missing: true, fullurl };
  const isList = ARTICLES[title] === null;
  return {
    title, fullurl, pageid: 1,
    description: isList ? "Topics referred to by the same term" : ARTICLES[title],
    extract: title === "Lyndon B. Johnson" ? "Lyndon Baines Johnson (; August 27, 1908 – January 22, 1973) was a president." : `${title} is\na thing.`,
    ...(isList ? { pageprops: { disambiguation: "" } } : {})
  };
}

const realFetch = global.fetch;
async function wikiFetch(url, options) {
  const { hostname, searchParams: q } = new URL(String(url));
  if (hostname !== "en.wikipedia.org") return realFetch(url, options);
  requests.push(Object.fromEntries(q));
  let body;
  if (q.get("action") === "parse") {
    body = { parse: { wikitext: q.get("page") === "Colonia" ? "* [[Colonia (film)]], 2015\n* [[Colonia del Sacramento]], a city in Uruguay" : "* [[Mercury (planet)]], the closest planet\n* [[Mercury (automobile)]], a car brand" } };
  } else if (q.get("generator") === "search") {
    body = /seattle/i.test(q.get("gsrsearch")) ? { query: { pages: [page("Seattle")] } } : { batchcomplete: true };
  } else {
    const query = { pages: [], redirects: [], normalized: [] };
    for (const asked of q.get("titles").split("|")) {
      const clean = asked[0].toUpperCase() + asked.slice(1);
      if (clean !== asked) query.normalized.push({ from: asked, to: clean });
      const redirect = REDIRECTS[clean];
      if (redirect) query.redirects.push({ from: clean, ...redirect });
      const title = redirect?.to || clean;
      if (!query.pages.some((p) => p.title === title)) query.pages.push(page(title));
    }
    body = { query };
  }
  return new Response(JSON.stringify(body));
}

module.exports = { wikiFetch, requests };
if (module.parent?.id === "internal/preload") global.fetch = wikiFetch;
