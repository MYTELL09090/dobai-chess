
const express = require("express");
const { spawn } = require("child_process");
const path = require("path");

const app = express();
app.use(express.static(__dirname));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

const enginePath =
  process.env.STOCKFISH_PATH ||
  (process.platform === "win32"
    ? path.join(__dirname, "engine", "stockfish-windows-x86-64-universal.exe")
    : path.join(__dirname, "engine", "stockfish"));

const engine = spawn(enginePath);
let buffer = "";
let currentResponse = null;
let busy = false;
const queue = [];

engine.stdout.on("data", (data) => {
  buffer += data.toString();
  const lines = buffer.split(/\r?\n/);
  buffer = lines.pop();

  for (const line of lines) {
    if (line.startsWith("bestmove ") && currentResponse) {
      const response = currentResponse;
      currentResponse = null;
      busy = false;

      response.json({ move: line.split(" ")[1] });
      nextSearch();
    }
  }
});

engine.on("error", (err) => {
  console.error("Erreur Stockfish :", err);
});

function nextSearch() {
  if (busy || queue.length === 0) return;

  busy = true;
  const job = queue.shift();
  currentResponse = job.res;

  engine.stdin.write("position fen " + job.fen + "\n");
  engine.stdin.write("go depth 12\n");
}

app.get("/move", (req, res) => {
  const fen = req.query.fen;

  if (!fen) return res.status(400).json({ error: "FEN manquant" });

  queue.push({ fen, res });
  nextSearch();
});

app.listen(3000, () => {
  console.log("DobAI Chess: http://localhost:3000");
  console.log("Stockfish 19 prêt !");
});
