require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const Board = require("../models/Board");
const Stroke = require("../models/Stroke");
const { saveImage } = require("../services/boardAssets");

async function migrateBoardImages() {
  let converted = 0;
  let unsupported = 0;
  const image = { type: "image", src: /^data:image\// };

  async function store(boardId, stroke) {
    try {
      return (await saveImage(String(boardId), stroke)).assetId;
    } catch (error) {
      if (error.code !== "INVALID_IMAGE") throw error;
      unsupported++;
      return null;
    }
  }

  for await (const stroke of Stroke.find(image).select("boardId type src").lean().cursor({ batchSize: 16 })) {
    const assetId = await store(stroke.boardId, stroke);
    if (!assetId) continue;
    const result = await Stroke.updateOne({ _id: stroke._id, src: stroke.src }, {
      $set: { assetId }, $unset: { src: 1 },
    }, { timestamps: false });
    converted += result.modifiedCount;
  }

  for await (const board of Board.find({ strokes: { $elemMatch: image } }).select("strokes").lean().cursor({ batchSize: 8 })) {
    for (const stroke of board.strokes) {
      if (stroke.type !== "image" || !image.src.test(stroke.src)) continue;
      const assetId = await store(board._id, stroke);
      if (!assetId) continue;
      const result = await Board.updateOne({ _id: board._id }, {
        $set: { "strokes.$[image].assetId": assetId }, $unset: { "strokes.$[image].src": 1 },
      }, { arrayFilters: [{ "image.strokeId": stroke.strokeId, "image.src": stroke.src }], timestamps: false });
      converted += result.modifiedCount;
    }
  }
  return { converted, unsupported };
}

async function main() {
  if (!process.env.MONGODB_URL) throw new Error("MONGODB_URL is required");
  await mongoose.connect(process.env.MONGODB_URL);
  try {
    const { converted, unsupported } = await migrateBoardImages();
    console.log(`Converted ${converted} image records. ${unsupported} unsupported records were kept inline.`);
    if (unsupported) process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) main().catch((error) => {
  console.error("Image migration failed:", error.message);
  process.exitCode = 1;
});

module.exports = { migrateBoardImages };
