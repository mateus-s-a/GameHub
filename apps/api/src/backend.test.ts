import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { TicTacToeLogic } from "@gamehub/tic-tac-toe";
import { RPSLogic } from "@gamehub/rock-paper-scissors";
import { HangmanLogic } from "@gamehub/hangman";
import { MemoryCardLogic } from "@gamehub/memory-card";
import { RoomManager } from "./RoomManager";
import { normalizeMatchResult } from "./services/matchService";

test("normalizeMatchResult maps socket IDs to persistent session IDs", () => {
  const socketMap: Record<string, string> = {
    "sock-1": "sess-aaa",
    "sock-2": "sess-bbb",
  };
  const out = normalizeMatchResult(
    { winnerId: "sock-1", scores: { "sock-1": 2, "sock-2": 1 } },
    (id) => socketMap[id] || id,
  );
  assert.equal(out.winnerId, "sess-aaa");
  assert.deepEqual(out.scores, { "sess-aaa": 2, "sess-bbb": 1 });

  const draw = normalizeMatchResult({ winnerId: null, scores: {} }, (id) => id);
  assert.equal(draw.winnerId, null);
});

test("rebindPlayer lets reconnected sockets keep playing across game engines", () => {
  const ttt = new TicTacToeLogic();
  ttt.addPlayer("sock-old");
  ttt.addPlayer("sock-2");
  ttt.rebindPlayer("sock-old", "sock-new");
  assert.equal(ttt.makeMove("sock-new", 0), true);
  assert.equal(ttt.makeMove("sock-old", 1), false);

  const rps = new RPSLogic(3);
  rps.addPlayer("sock-old");
  rps.addPlayer("sock-2");
  rps.startGame();
  rps.commitChoice("sock-old", "rock");
  rps.rebindPlayer("sock-old", "sock-new");
  assert.equal(rps.players.has("sock-new"), true);
  assert.equal(rps.commitChoice("sock-2", "scissors"), true);
  assert.equal(rps.players.get("sock-new")?.score, 1);

  const hm = new HangmanLogic("NODE", ["sock-old", "sock-2"], {
    maxRounds: 2,
    timeLimitSec: 30,
  });
  hm.rebindPlayer("sock-old", "sock-new");
  assert.equal(hm.submitGuess("sock-new", "N"), true);
  assert.equal(hm.state.players["sock-old"], undefined);

  const mc = new MemoryCardLogic(["sock-old", "sock-2"]);
  mc.currentTurnIndex = 0;
  mc.rebindPlayer("sock-old", "sock-new");
  assert.equal(mc.flipCard("sock-new", 0).success, true);
});

test("RoomManager tracks socket rebind and resets starting status on leave", () => {
  const rm = new RoomManager();
  const room = rm.createRoom(
    "ttt",
    "sess-1",
    "Alice",
    2,
    { maxRounds: 3, timeLimit: 15 },
    "sock-1",
  );
  rm.joinRoom(room.id, "sess-2", "Bob", "sock-2");
  assert.equal(rm.getPlayerIdBySocketId("sock-1"), "sess-1");

  rm.rebindPlayer(room.id, "sess-1", "sock-1b");
  assert.equal(rm.getPlayerIdBySocketId("sock-1"), null);
  assert.equal(rm.getPlayerIdBySocketId("sock-1b"), "sess-1");

  room.status = "starting";
  room.countdown = 3;
  const afterLeave = rm.leaveRoom(room.id, "sess-2");
  assert.equal(afterLeave?.status, "waiting");
  assert.equal(afterLeave?.countdown, null);
});

test("AuthService throws in production when JWT_SECRET is missing", () => {
  const authServicePath = path.join(__dirname, "services", "authService.js");
  assert.throws(
    () => {
      execFileSync(process.execPath, ["-e", `require(${JSON.stringify(authServicePath)})`], {
        env: { ...process.env, NODE_ENV: "production", JWT_SECRET: "" },
        stdio: "pipe",
      });
    },
    /JWT_SECRET environment variable must be set in production/,
  );
});
