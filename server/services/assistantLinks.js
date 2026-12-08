const { get } = require("node:https");
const { isIP } = require("node:net");
const { Resolver } = require("node:dns/promises");
const ipaddr = require("ipaddr.js");
const { loadBuffer } = require("cheerio");

const MAX_BYTES = 768 * 1024;
const MAX_REDIRECTS = 3;

function publicAddress(address) {
  return isIP(address) === 4 && ipaddr.parse(address).range() === "unicast" && address !== "168.63.129.16";
}

function parsePublicUrl(input) {
  if (typeof input !== "string" || input.length > 1800) return null;
  try {
    const url = new URL(input);
    const host = url.hostname.replace(/\.$/, "");
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !host.includes(".") || /\.(?:local|internal|localhost|home\.arpa)$/.test(host) || (isIP(host) && !publicAddress(host))) return null;
    url.hash = "";
    return url;
  } catch { return null; }
}

function readResponse(url, address, signal) {
  return new Promise((resolve, reject) => {
    // Connect to the address we checked while keeping TLS verification for the original hostname.
    const request = get(url, {
      agent: false, family: 4, signal, maxHeaderSize: 16384,
      lookup: (_hostname, options, callback) => options.all
        ? callback(null, [{ address, family: 4 }]) : callback(null, address, 4),
      headers: { Accept: "text/html, text/plain", "Accept-Encoding": "identity", "User-Agent": "Whiteboard-Assistant/1.0" },
    }, async (response) => {
      try {
        if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
          response.destroy();
          return resolve({ redirect: new URL(response.headers.location, url).href });
        }
        const contentType = String(response.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
        if (response.statusCode !== 200 || !["text/html", "text/plain"].includes(contentType) ||
          ![undefined, "identity"].includes(response.headers["content-encoding"]) || Number(response.headers["content-length"]) > MAX_BYTES) {
          response.destroy();
          return reject(new Error("This page did not return readable public text"));
        }
        const chunks = [];
        let bytes = 0;
        for await (const chunk of response) {
          bytes += chunk.length;
          if (bytes > MAX_BYTES) throw new Error("The page is too large");
          chunks.push(chunk);
        }
        resolve({ contentType, buffer: Buffer.concat(chunks) });
      } catch (error) { reject(error); }
    });
    request.once("error", reject);
  });
}

function extractPage(buffer, contentType, hostname) {
  if (contentType === "text/plain") return { title: hostname, text: buffer.toString("utf8").trim().slice(0, 16000) };
  const $ = loadBuffer(buffer, { scriptingEnabled: false });
  const title = $("title").first().text().trim().slice(0, 160) || hostname;
  $("script, style, nav, footer, aside, svg, iframe, template, noscript, [hidden], [aria-hidden='true']").remove();
  const main = $("main, [role='main'], article").first();
  const root = main.length ? main : $("body");
  root.find("p, h1, h2, h3, h4, li, pre, blockquote, tr").after("\n");
  const text = root.text().split(/\n+/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").slice(0, 16000);
  return { title, text };
}

async function readPublicPage(input, requestSignal) {
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(8000)]);
  const resolver = new Resolver({ timeout: 1500, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (let step = 0; step <= MAX_REDIRECTS; step++) {
      signal.throwIfAborted();
      const url = parsePublicUrl(input);
      if (!url) throw new Error("Use a publicly accessible HTTPS link");
      const addresses = isIP(url.hostname) ? [url.hostname] : await resolver.resolve4(url.hostname);
      if (!addresses.length || addresses.some((address) => !publicAddress(address))) throw new Error("Use a publicly accessible HTTPS link");
      const result = await readResponse(url, addresses[0], signal);
      if (result.redirect) { input = result.redirect; continue; }
      const page = extractPage(result.buffer, result.contentType, url.hostname);
      if (page.text.length < 25) throw new Error("The page did not have enough readable text");
      return { ...page, url: url.href };
    }
    throw new Error("The link redirected too many times");
  } finally { signal.removeEventListener("abort", cancel); }
}

module.exports = { parsePublicUrl, readPublicPage };
