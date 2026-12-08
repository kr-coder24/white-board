const express = require("express");
const { auth } = require("../middleware/auth");
const { canWriteBoard } = require("../sockets/boardAuth");
const { isId } = require("../utils/validateStroke");
const { parseFlowchartRequest, reserveFlowchartRequest, generateFlowchart } = require("../services/flowchartAi");
const { parseAssistantRequest, generateAssistantResponse } = require("../services/boardAssistant");

const router = express.Router();
const requestBody = express.json({ limit: "4mb", inflate: false });

router.use(auth);

async function authorizeEditor(req, res, next) {
  const { id } = req.params;
  const shareId = req.query.shareId;
  if (shareId !== undefined && !isId(shareId)) return res.status(400).json({ message: "Invalid share link" });
  if (!(await canWriteBoard(id, req.userId, shareId)).ok) return res.status(403).json({ message: "You need edit access to draft a flowchart" });
  if (!process.env.GROQ_API_KEY) return res.status(503).json({ message: "AI Flowchart needs a server-side GROQ_API_KEY" });
  next();
}

const respond = (parse, generate, invalid) => async (req, res) => {
  const request = parse(req.body);
  if (!request) return res.status(400).json({ message: invalid });
  if (!await reserveFlowchartRequest(req.userId)) return res.status(429).json({ message: "You've reached a daily AI generation limit. Try again tomorrow." });

  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once("close", abort);
  try {
    const result = await generate(request, req.params.id, controller.signal);
    if (controller.signal.aborted) return;
    if (!(await canWriteBoard(req.params.id, req.userId, req.query.shareId)).ok) {
      return res.status(403).json({ message: "Edit access was revoked" });
    }
    res.json(result);
  } catch (error) {
    if (controller.signal.aborted) return;
    if (error.aiStatus) return res.status(error.aiStatus).json({ message: error.message });
    throw error;
  } finally {
    res.off("close", abort);
  }
};

router.post("/boards/:id/flowchart", authorizeEditor, requestBody, respond(parseFlowchartRequest,
  async (request, _boardId, signal) => ({ draft: await generateFlowchart(request, signal) }),
  "Provide a short prompt, a supported attachment, or both"));
router.post("/boards/:id/assistant", authorizeEditor, requestBody, respond(parseAssistantRequest, generateAssistantResponse,
  "Provide a short prompt, a supported file, or up to two public HTTPS links"));

module.exports = router;
