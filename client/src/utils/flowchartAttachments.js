export const MAX_AI_FILE_BYTES = 12_000_000;
const MAX_IMAGE_EDGE = 1600;
const MAX_PDF_PAGES = 30;

function imageData(canvas) {
  let url = canvas.toDataURL("image/jpeg", 0.85);
  if (url.length > 1_400_000) url = canvas.toDataURL("image/jpeg", 0.65);
  if (!url.startsWith("data:image/jpeg;base64,") || url.length > 1_400_000) throw new Error("Could not prepare the image. Choose a smaller file.");
  return url;
}

async function readImage(file, signal) {
  let image;
  try { image = await createImageBitmap(file); } catch { throw new Error("This image could not be opened."); }
  try {
    signal.throwIfAborted();
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { name: file.name, pages: [], images: [{ page: 1, url: imageData(canvas) }] };
  } finally {
    image.close();
  }
}

async function readPdf(file, signal) {
  const [{ getDocument, GlobalWorkerOptions, OPS }, { default: workerSrc }] = await Promise.all([
    import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  const data = await file.arrayBuffer();
  signal.throwIfAborted();
  GlobalWorkerOptions.workerSrc = workerSrc;
  const task = getDocument({ data, isEvalSupported: false, useWasm: false, maxImageSize: 10_000_000 });
  const cancel = () => { void task.destroy().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PDF_PAGES) throw new Error(`Choose a PDF with up to ${MAX_PDF_PAGES} pages.`);
    const pages = [];
    const images = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(pageNumber);
      const { items } = await page.getTextContent();
      const text = items.map((item) => item.str ? `${item.str}${item.hasEOL ? "\n" : " "}` : "").join("").trim().slice(0, 8000);
      if (text) pages.push({ page: pageNumber, text });
      if (text.length < 60 && images.length < 2) {
        const operators = (await page.getOperatorList()).fnArray;
        const drawings = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.constructPath];
        if (operators.some((operation) => drawings.includes(operation))) {
          const size = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(2, MAX_IMAGE_EDGE / Math.max(size.width, size.height)) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.ceil(viewport.width));
          canvas.height = Math.max(1, Math.ceil(viewport.height));
          await page.render({ canvas, viewport }).promise;
          images.push({ page: pageNumber, url: imageData(canvas) });
        }
      }
      page.cleanup();
    }
    if (!pages.length && !images.length) throw new Error("The PDF has no readable pages.");
    return { name: file.name, pages, images };
  } catch (error) {
    if (error.name === "PasswordException") throw new Error("Unlock the PDF before uploading it.");
    if (error.name === "InvalidPDFException") throw new Error("This PDF could not be opened.");
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!signal.aborted) await task.destroy();
  }
}

export function readFlowchartAttachment(file, signal) {
  if (!file.size || file.size > MAX_AI_FILE_BYTES) throw new Error("Choose a nonempty file up to 12 MB.");
  if (file.type === "application/pdf" || (!file.type && /\.pdf$/i.test(file.name))) return readPdf(file, signal);
  if (/^image\/(jpeg|png|webp)$/.test(file.type) || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name))) return readImage(file, signal);
  throw new Error("Choose a PDF, PNG, JPEG, or WebP file.");
}
