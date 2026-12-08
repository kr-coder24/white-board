const Stroke = require("../models/Stroke");
const { parsePublicUrl, readPublicPage } = require("./assistantLinks");
const { parseFlowchartRequest, generateFlowchart, requestGroq, retrievePages, aiError, object, array, string, integer, text } = require("./flowchartAi");

const MODES = ["chat", "flowchart", "image"];
const sourceNotes = array(object({ page: integer, text: string }));
const chatSchema = object({ message: string, sourceNotes });
const shapes = ["rect", "ellipse", "line", "triangle"];
const sceneSchema = object({ title: string, message: string, background: string, sourceNotes,
  elements: array(object({ shape: { type: "string", enum: shapes }, color: string,
    x: integer, y: integer, w: integer, h: integer, x2: integer, y2: integer })) });
const color = (value) => typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);

function inferredMode(prompt) {
  if (/^\s*(?:please\s+)?(?:generate|create|draw|make|design|paint)\b[^\n.!?]{0,35}\b(?:image|illustration|picture|poster|logo|artwork)\b/i.test(prompt)) return "image";
  if (/^\s*(?:please\s+)?(?:generate|create|draw|make|draft|turn|convert)\b[^\n.!?]{0,65}\b(?:flowchart|flow chart|process diagram)\b/i.test(prompt)) return "flowchart";
  return "chat";
}

function parseAssistantRequest(value) {
  if (!value || !MODES.includes(value.mode) || (value.links !== undefined && !Array.isArray(value.links)) ||
    (value.history !== undefined && !Array.isArray(value.history))) return null;
  const rawPrompt = text(value.prompt, 1800);
  const inferredLinks = (rawPrompt.match(/https:\/\/[^\s<>"']+/gi) || []).map((url) => url.replace(/[),.;!?]+$/, ""));
  const parsedLinks = [...(value.links || []), ...inferredLinks].map(parsePublicUrl);
  if (parsedLinks.some((url) => !url)) return null;
  const links = [...new Set(parsedLinks.map((url) => url.href))];
  if (links.length > 2) return null;
  const mode = value.mode === "chat" ? inferredMode(rawPrompt) : value.mode;
  const prompt = rawPrompt || ((value.source || links.length) && (mode === "flowchart" ? "Create a flowchart from the source evidence." :
    mode === "image" ? "Illustrate the main idea in the supplied sources." : "Summarize the supplied sources and their key points."));
  if (!prompt || (typeof value.prompt === "string" && value.prompt.length > 1800)) return null;
  const request = parseFlowchartRequest({ prompt, source: value.source, draft: mode === "flowchart" ? value.draft : undefined });
  if (!request) return null;
  const history = (value.history || []).slice(-6).map((turn) => ({ request: text(turn?.request, 600), response: text(turn?.response, 950) }))
    .filter((turn) => turn.request && turn.response);
  return { ...request, mode, links, history, includeBoard: value.includeBoard === true };
}

async function boardText(boardId) {
  const strokes = await Stroke.find({ boardId, isDeleted: false, type: { $in: ["text", "sticky"] } })
    .select("text -_id").sort({ updatedAt: -1 }).limit(24).lean();
  return strokes.map((stroke) => text(stroke.text, 350)).filter(Boolean).join("\n").slice(0, 2200);
}

function validScene(output) {
  if (!color(output?.background) || !Array.isArray(output.elements) || !output.elements.length || output.elements.length > 32) return null;
  const keys = ["x", "y", "w", "h", "x2", "y2"];
  const elements = [];
  for (const item of output.elements) {
    if (!shapes.includes(item?.shape) || !color(item.color) || keys.some((key) => !Number.isInteger(item[key]) || item[key] < 0 || item[key] > 1000)) return null;
    elements.push({ shape: item.shape, color: item.color, ...Object.fromEntries(keys.map((key) => [key, item[key]])) });
  }
  return { title: text(output.title, 100) || "Board illustration", background: output.background, elements };
}

async function generateHostedImage(prompt, signal) {
  const account = process.env.CLOUDFLARE_AI_ACCOUNT_ID;
  const key = process.env.CLOUDFLARE_AI_API_TOKEN;
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/black-forest-labs/flux-1-schnell`;
  try {
    const response = await fetch(endpoint, { method: "POST", signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ prompt, steps: 4 }) });
    if (response.status === 429) throw aiError(429, "The image provider is busy. Try again shortly.");
    if (!response.ok) throw new Error();
    const { result } = await response.json();
    const image = result?.image;
    if (typeof image !== "string" || image.length > 2_666_668 || !/^(?:\/9j\/|iVBORw0KGgo)[A-Za-z0-9+/]+={0,2}$/.test(image)) throw new Error();
    return `data:image/${image.startsWith("/9j/") ? "jpeg" : "png"};base64,${image}`;
  } catch (error) {
    if (signal.aborted || error.aiStatus) throw error;
    throw aiError(502, "The image provider couldn't make this image. Try again shortly.");
  }
}

async function boardAssistant(request, boardId, signal) {
  const [links, existingText] = await Promise.all([
    Promise.allSettled(request.links.map((url) => readPublicPage(url, signal))),
    request.includeBoard ? boardText(boardId) : "",
  ]);
  signal.throwIfAborted();
  const available = links.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  if (request.links.length && !available.length && !request.source) {
    throw aiError(422, "Couldn't read the linked pages. Use a public HTTPS link or paste the relevant conversation into the chat.");
  }
  const warnings = links.length > available.length ? ["Some links couldn't be read. You can paste their text into the chat."] : [];
  const context = { history: request.history, board: existingText,
    links: available.flatMap((page) => retrievePages([{ page: 1, text: page.text }], request.prompt, null, 2)
      .map((part) => ({ title: page.title, excerpt: part.text }))) };
  const sources = available.map(({ url, title }) => ({ url, title }));
  if (request.mode === "flowchart") {
    return { kind: "flowchart", draft: await generateFlowchart(request, signal, context), sources, warnings };
  }
  const { output, sourceNotes: notes } = await requestGroq(request, signal, {
    name: request.mode === "image" ? "illustration" : "answer", schema: request.mode === "image" ? sceneSchema : chatSchema, context,
    instructions: request.mode === "image" ? [
      "Create a polished flat illustration for an editable whiteboard. Compose visually meaningful shapes in a 1000 by 1000 normalized canvas. Use between 4 and 24 shapes, layered from background to foreground.",
      "Allowed shapes are rect, ellipse, triangle and line with solid 6-digit hex colors. x/y is the top left and w/h the size for filled shapes. For a line, x/y is its start, x2/y2 its end and w its thickness. Set unused numeric fields to 0. Keep all coordinates within the canvas.",
      "Use the prompt's actual subjects and colors. Return a short title and a one-sentence message.",
    ].join(" ") : [
      "You are a general assistant inside a collaborative whiteboard. Answer questions, brainstorm, summarize, compare, draft copy and turn source material into practical notes. Use the latest request and earlier conversation for continuity.",
      "Return a clear, useful plain-text message. Ground claims about provided sources in the evidence, name the relevant source where helpful and distinguish uncertain inferences. Keep the answer around 1200 characters so it fits on a board note.",
    ].join(" "),
  });
  const message = text(output?.message, 2400);
  if (request.mode === "chat") {
    if (!message) throw aiError(502, "The assistant returned an empty answer. Try again.");
    return { kind: "chat", message, sourceNotes: notes, sources, warnings };
  }
  const scene = validScene(output);
  if (!scene) throw aiError(422, "The assistant couldn't draw that illustration. Try a simpler composition.");
  return { kind: "image", scene, message: message || "Board illustration ready.", sourceNotes: notes, sources, warnings };
}

async function generateAssistantResponse(request, boardId, signal) {
  if (request.mode === "image" && !request.source && !request.links.length && !request.includeBoard &&
    /^[a-f0-9]{32}$/i.test(process.env.CLOUDFLARE_AI_ACCOUNT_ID || "") && process.env.CLOUDFLARE_AI_API_TOKEN) {
    const previous = request.history.at(-1)?.request;
    const prompt = [request.prompt, previous && `Earlier request for context: ${previous}`].filter(Boolean).join("\n").slice(0, 2048);
    return { kind: "image", image: await generateHostedImage(prompt, signal), message: "Your image is ready.", sourceNotes: [], sources: [], warnings: [] };
  }
  return boardAssistant(request, boardId, signal);
}

module.exports = { parseAssistantRequest, generateAssistantResponse };
