"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess, Square } from "chess.js";

const Chessground = dynamic(() => import("@react-chess/chessground"), {
  ssr: false,
});

function formatMs(ms: number) {
  const clamped = Math.max(0, ms);
  const totalSec = Math.floor(clamped / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// Alfred vibe: sharp, classy, not hateful
const ROASTS_MINOR = [
  "Master Wayne… that was optimistic.",
  "A bold choice. Not a good one, but bold.",
  "I’ve seen sturdier structures made of biscuits.",
  "Your position is… airy. Like Gotham at midnight.",
  "That move has the confidence of someone who didn’t calculate.",
  "I admire the creativity. I mourn the consequences.",
  "You may want to consider defending something. Anything.",
];

const ROASTS_MAJOR = [
  "Master Wayne, that was a blunder. Even I felt it.",
  "That was not a sacrifice. That was a donation.",
  "You’ve hung material with the elegance of a falling chandelier.",
  "I recommend a cape. To hide from that move.",
  "You have given your opponent… options. Too many options.",
  "If this were the Batcave, I’d turn off the monitors out of respect.",
];

const ROASTS_BRUTAL = [
  "Master Wayne… I cannot in good conscience defend that decision.",
  "You have made Gotham less safe with that move.",
  "That was a tactical error of historic proportions.",
  "I’m scheduling a meeting with Alfred. You need supervision.",
];

function pick(arr: string[]) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export default function PlayWithAhmad() {
  const engineRef = useRef<Worker | null>(null);
  const readyRef = useRef(false);

  const [fen, setFen] = useState(() => new Chess().fen());
  const [thinking, setThinking] = useState(false);

  // Timer
  const START_TIME_MS = 5 * 60 * 1000; // 5 minutes
  const [wTime, setWTime] = useState(START_TIME_MS);
  const [bTime, setBTime] = useState(START_TIME_MS);
  const wTimeRef = useRef(wTime);
  const bTimeRef = useRef(bTime);

  useEffect(() => { wTimeRef.current = wTime; }, [wTime]);
  useEffect(() => { bTimeRef.current = bTime; }, [bTime]);

  const fenRef = useRef(fen);
  useEffect(() => { fenRef.current = fen; }, [fen]);

  const game = useMemo(() => new Chess(fen), [fen]);

  // UI extras
  const [moves, setMoves] = useState<string[]>([]);
  const [roast, setRoast] = useState<string | null>(null);
  const [roastLog, setRoastLog] = useState<string[]>([]);
  const roastTimeoutRef = useRef<number | null>(null);

  function showRoast(text: string) {
    setRoast(text);
    setRoastLog((prev) => [text, ...prev].slice(0, 16));
    if (roastTimeoutRef.current) window.clearTimeout(roastTimeoutRef.current);
    roastTimeoutRef.current = window.setTimeout(() => setRoast(null), 2600);
  }

  // Eval tracking from worker (white perspective cp)
  const lastEvalRef = useRef<number>(0);

  function requestEval(depth = 4) {
    const worker = engineRef.current;
    if (!worker || !readyRef.current) return;
    worker.postMessage(`position fen ${fenRef.current}`);
    worker.postMessage(`eval depth ${depth}`);
  }

  // Worker setup
  useEffect(() => {
    const worker = new Worker(`/ahmad.worker.js?v=${Date.now()}`);
    engineRef.current = worker;

    worker.onmessage = (e) => {
      const text = String(e.data);

      // Engine ready
      if (text === "STOCKFISH_READY") {
        readyRef.current = true;
        worker.postMessage("uci");
        worker.postMessage("ucinewgame");

        // Choose personality here (change anytime):
        worker.postMessage("setoption name Personality value ITALIAN");
        // worker.postMessage("setoption name Personality value CARO");
        // worker.postMessage("setoption name Personality value SICILIAN");
        // worker.postMessage("setoption name Personality value FRENCH");
        // worker.postMessage("setoption name Personality value LONDON");

        // baseline eval at start
        requestEval(3);
        return;
      }

      // Receive eval score (white perspective)
      if (text.startsWith("evalscore ")) {
        const cp = parseInt(text.split(" ")[1], 10);
        if (!Number.isFinite(cp)) return;

        const prev = lastEvalRef.current;
        lastEvalRef.current = cp;

        // If white eval dropped sharply after your move => roast
        // thresholds: tweak to roast more/less
        const drop = cp - prev;

        if (drop < -450) showRoast(pick(ROASTS_BRUTAL));
        else if (drop < -250) showRoast(pick(ROASTS_MAJOR));
        else if (drop < -150) showRoast(pick(ROASTS_MINOR));
        return;
      }

      // Best move from engine
      if (!text.startsWith("bestmove")) return;

      const moveStr = text.split(" ")[1];
      if (!moveStr || moveStr === "(none)") {
        setThinking(false);
        return;
      }

      const from = moveStr.slice(0, 2);
      const to = moveStr.slice(2, 4);
      const promotion = moveStr.length === 5 ? moveStr[4] : undefined;

      const g = new Chess(fenRef.current);
      if (g.turn() === "b" && !g.isGameOver()) {
        const moved = g.move({ from, to, promotion: promotion as any });
        if (moved) {
          setFen(g.fen());
          setMoves(g.history());
          // Ask for eval after Ahmad plays too (optional)
          requestEval(3);
        }
      }

      setThinking(false);
    };

    worker.onerror = (e: any) => {
      console.error("Worker error message:", e?.message);
      console.error("Worker error filename:", e?.filename);
      console.error("Worker error lineno/colno:", e?.lineno, e?.colno);
      console.error("Worker error object:", e?.error);
      console.error("Raw error event:", e);
      setThinking(false);
    };

    return () => {
      worker.terminate();
      engineRef.current = null;
      readyRef.current = false;
    };
  }, []);

  // Clock ticking
  useEffect(() => {
    const id = window.setInterval(() => {
      const g = new Chess(fenRef.current);
      if (g.isGameOver()) return;
      if (wTimeRef.current <= 0 || bTimeRef.current <= 0) return;

      if (g.turn() === "w") setWTime((t) => Math.max(0, t - 1000));
      else setBTime((t) => Math.max(0, t - 1000));
    }, 1000);

    return () => window.clearInterval(id);
  }, []);

  // Ask Ahmad to move using time controls
  useEffect(() => {
    const worker = engineRef.current;
    if (!worker || !readyRef.current) return;
    if (thinking) return;

    const g = new Chess(fenRef.current);
    if (wTimeRef.current <= 0 || bTimeRef.current <= 0) return;

    if (g.turn() === "b" && !g.isGameOver()) {
      setThinking(true);

      setTimeout(() => {
        worker.postMessage(`position fen ${g.fen()}`);
        worker.postMessage(`go wtime ${wTimeRef.current} btime ${bTimeRef.current}`);
      }, 80);
    }
  }, [fen, thinking]);

  function reset() {
    if (readyRef.current) engineRef.current?.postMessage("ucinewgame");
    const g = new Chess();
    setFen(g.fen());
    setMoves([]);
    setThinking(false);
    setWTime(START_TIME_MS);
    setBTime(START_TIME_MS);
    setRoast(null);
    setRoastLog([]);
    lastEvalRef.current = 0;
    requestEval(3);
  }

  function tryHumanMove(from: Square, to: Square) {
    const g = new Chess(fen);

    if (g.turn() !== "w") return;
    if (g.isGameOver()) return;
    if (wTimeRef.current <= 0) return;

    const move = g.move({ from, to, promotion: "q" });
    if (move) {
      setFen(g.fen());
      setMoves(g.history());

      // Ask eval after your move to roast if needed
      requestEval(4);
    }
  }

  const config = useMemo(() => {
    const g = new Chess(fen);
    const dests = new Map<string, string[]>();

    if (g.turn() === "w" && !g.isGameOver()) {
      const ms = g.moves({ verbose: true }) as any[];
      for (const m of ms) {
        if (!dests.has(m.from)) dests.set(m.from, []);
        dests.get(m.from)!.push(m.to);
      }
    }

    return {
      fen,
      orientation: "white" as const,
      turnColor: g.turn() === "w" ? ("white" as const) : ("black" as const),
      movable: {
        free: false,
        color: "white" as const,
        dests,
        showDests: true,
      },
      events: {
        move: (orig: string, dest: string) => tryHumanMove(orig as Square, dest as Square),
      },
    };
  }, [fen]);

  const status =
    game.isCheckmate() ? "Checkmate." :
    game.isDraw() ? "Draw." :
    wTime <= 0 ? "White out of time." :
    bTime <= 0 ? "Black out of time." :
    game.turn() === "w" ? "Your move." :
    thinking ? "Ahmad is thinking…" :
    "Ahmad to move.";

  return (
    <div className="bat-page">
      <div className="bat-shell">
        <header className="bat-header">
          <div className="bat-title">
            <div className="bat-logo">🦇</div>
            <div>
              <div className="bat-h1">Batcomputer</div>
              <div className="bat-sub">AHMAD ENGINE • Alfred commentary enabled</div>
            </div>
          </div>

          <div className="bat-clocks">
            <div className={`bat-clock ${game.turn() === "w" && !game.isGameOver() ? "active" : ""}`}>
              <div className="label">White (You)</div>
              <div className="time">{formatMs(wTime)}</div>
            </div>
            <div className={`bat-clock ${game.turn() === "b" && !game.isGameOver() ? "active" : ""}`}>
              <div className="label">Black (Ahmad)</div>
              <div className="time">{formatMs(bTime)}</div>
            </div>
          </div>
        </header>

        <main className="bat-main">
          <section className="bat-panel">
            <div className="bat-status">{status}</div>

            <div className="bat-board">
              {/* @ts-ignore */}
              <Chessground config={config} contained />
            </div>

            <div className="bat-actions">
              <button className="btn accent" onClick={reset}>New Game</button>
              <button className="btn" onClick={() => showRoast(pick(ROASTS_MINOR))}>Roast Me</button>
            </div>

            {roast && <div className="bat-roast">{roast}</div>}

            <div className="bat-box">
              <div className="box-title">Moves</div>
              <div className="box-body">{moves.length ? moves.join("  ") : "No moves yet."}</div>
            </div>
          </section>

          <section className="bat-panel">
            <div className="bat-h2">🟡 Gotham Roast Log</div>
            <div className="bat-muted">Blunders will be remembered. Permanently.</div>

            <div className="bat-log">
              {roastLog.length ? roastLog.map((r, i) => (
                <div key={i} className="log-item">{r}</div>
              )) : (
                <div className="log-item">Make a blunder. I’ll provide the narration.</div>
              )}
            </div>
          </section>
        </main>
      </div>

      <style jsx>{`
        .bat-page{
          min-height: 100dvh;
          padding: 16px;
          background:
            radial-gradient(900px 600px at 50% -15%, rgba(255,210,0,0.18), transparent 60%),
            linear-gradient(180deg, #0b0e14, #07080c);
          color: #e8ecf2;
          font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Arial;
          display:grid;
          place-items:center;
        }
        .bat-shell{
          width: min(980px, 100%);
          display:grid;
          gap: 12px;
        }
        .bat-header{
          display:flex;
          align-items:center;
          justify-content:space-between;
          gap: 12px;
          flex-wrap: wrap;
          padding: 12px 14px;
          border-radius: 18px;
          border: 1px solid rgba(255,255,255,0.08);
          background: rgba(255,255,255,0.04);
          box-shadow: 0 10px 30px rgba(0,0,0,0.35);
        }
        .bat-title{ display:flex; gap:10px; align-items:center; }
        .bat-logo{
          width: 42px; height: 42px;
          display:grid; place-items:center;
          border-radius: 14px;
          border: 1px solid rgba(255,210,0,0.30);
          background: rgba(255,210,0,0.10);
        }
        .bat-h1{ font-weight: 900; letter-spacing: 0.4px; font-size: 18px; }
        .bat-sub{ opacity: 0.75; font-size: 12px; }
        .bat-clocks{ display:flex; gap:10px; flex-wrap:wrap; }
        .bat-clock{
          min-width: 150px;
          padding: 10px 12px;
          border-radius: 16px;
          border: 1px solid rgba(255,255,255,0.10);
          background: rgba(255,255,255,0.03);
        }
        .bat-clock.active{
          border: 1px solid rgba(255,210,0,0.55);
          background: rgba(255,210,0,0.10);
        }
        .label{ font-size: 12px; opacity: 0.8; }
        .time{ font-size: 22px; font-weight: 900; }

        .bat-main{
          display:grid;
          gap: 12px;
          grid-template-columns: 1fr;
        }
        @media (min-width: 880px){
          .bat-main{
            grid-template-columns: minmax(280px,520px) 1fr;
            align-items:start;
          }
        }
        .bat-panel{
          border-radius: 18px;
          border: 1px solid rgba(255,255,255,0.08);
          background: rgba(255,255,255,0.04);
          box-shadow: 0 10px 30px rgba(0,0,0,0.35);
          padding: 12px;
        }
        .bat-status{ font-weight: 800; opacity: 0.9; }
        .bat-board{
          width: 100%;
          aspect-ratio: 1 / 1;
          margin-top: 10px;
        }
        .bat-actions{
          display:flex;
          gap: 10px;
          flex-wrap:wrap;
          margin-top: 10px;
        }
        .btn{
          padding: 10px 12px;
          border-radius: 14px;
          border: 1px solid rgba(255,255,255,0.12);
          background: rgba(255,255,255,0.06);
          color: #e8ecf2;
          font-weight: 800;
          cursor: pointer;
        }
        .btn.accent{
          border: 1px solid rgba(255,210,0,0.30);
          background: rgba(255,210,0,0.10);
          color: rgba(255,210,0,0.95);
        }
        .bat-roast{
          margin-top: 10px;
          padding: 10px 12px;
          border-radius: 14px;
          border: 1px solid rgba(255,210,0,0.35);
          background: rgba(255,210,0,0.08);
          color: rgba(255,210,0,0.95);
          font-weight: 900;
          line-height: 1.25;
        }
        .bat-box{
          margin-top: 10px;
          padding: 10px 12px;
          border-radius: 14px;
          border: 1px solid rgba(255,255,255,0.10);
          background: rgba(0,0,0,0.20);
        }
        .box-title{ font-weight: 900; opacity: 0.9; margin-bottom: 6px; }
        .box-body{ font-size: 13px; line-height: 1.45; opacity: 0.95; max-height: 160px; overflow:auto; }

        .bat-h2{ font-weight: 900; letter-spacing: 0.4px; }
        .bat-muted{ opacity: 0.75; font-size: 13px; margin-top: 4px; }
        .bat-log{
          margin-top: 10px;
          display:grid;
          gap: 8px;
          max-height: 380px;
          overflow:auto;
        }
        .log-item{
          padding: 10px 12px;
          border-radius: 14px;
          border: 1px solid rgba(255,255,255,0.10);
          background: rgba(0,0,0,0.22);
          font-weight: 750;
        }
      `}</style>
    </div>
  );
}
