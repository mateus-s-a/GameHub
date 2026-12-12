import { prisma } from "../lib/prisma";
import { roomManager } from "../RoomManager";
import { RoomInfo } from "@gamehub/types";

export function normalizeMatchResult(
  result: { winnerId?: string | null; scores?: Record<string, number> },
  resolveId: (id: string) => string = (id) =>
    roomManager.getPlayerIdBySocketId(id) || id,
): { winnerId: string | null; scores: Record<string, number> } {
  const winnerId = result.winnerId ? resolveId(result.winnerId) : null;
  const scores: Record<string, number> = {};
  if (result.scores) {
    for (const [playerId, score] of Object.entries(result.scores)) {
      scores[resolveId(playerId)] = score;
    }
  }
  return { winnerId, scores };
}

/**
 * MatchService
 * Handles auditable persistence of game matches, results, and player scores in Neon PostgreSQL via Prisma.
 * All methods are fail-safe and non-blocking: database outages or connection delays will never crash WebSockets.
 */
export class MatchService {
  /**
   * Helper to verify if a userId actually exists in the database to prevent foreign key errors.
   */
  private static async getValidUserId(userId?: string): Promise<string | null> {
    if (!userId) return null;
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });
      return user ? user.id : null;
    } catch {
      return null;
    }
  }

  /**
   * Records the start of a match when countdown completes and game begins.
   */
  public static async recordMatchStart(room: RoomInfo): Promise<void> {
    try {
      const host = room.players.find((p) => p.isHost);
      const validHostId = await this.getValidUserId(host?.userId);

      // Validate user IDs for players to preserve relational integrity
      const playerCreations = await Promise.all(
        room.players.map(async (p) => {
          const validUserId = await this.getValidUserId(p.userId);
          return {
            sessionId: p.id,
            userId: validUserId,
            score: 0,
            isWinner: false,
          };
        }),
      );

      await prisma.match.upsert({
        where: { id: room.id },
        create: {
          id: room.id,
          gameType: room.gameType,
          status: "IN_PROGRESS",
          hostId: validHostId,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          config: (room.config as any) || {},
          players: {
            create: playerCreations,
          },
        },
        update: {
          status: "IN_PROGRESS",
        },
      });

      console.log(
        `[MatchService] Match ${room.id.substring(0, 8)} started in DB for ${room.gameType.toUpperCase()}`,
      );
    } catch (err) {
      console.warn(
        `[MatchService] Could not persist match start for ${room.id.substring(0, 8)}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  /**
   * Records match completion, marking winner and updating scores.
   */
  public static async recordMatchFinish(
    roomId: string,
    result: {
      winnerId?: string | null;
      scores?: Record<string, number>;
    },
  ): Promise<void> {
    try {
      const existingMatch = await prisma.match.findUnique({
        where: { id: roomId },
        include: { players: true },
      });

      if (!existingMatch) {
        console.warn(
          `[MatchService] Match ${roomId.substring(0, 8)} not found in DB for finish update`,
        );
        return;
      }

      const normalized = normalizeMatchResult(result);

      await prisma.match.update({
        where: { id: roomId },
        data: {
          status: "FINISHED",
          endedAt: new Date(),
          winnerId: normalized.winnerId,
        },
      });

      // Update individual player scores and winner flags using persistent sessionIds
      for (const [sessionId, score] of Object.entries(normalized.scores)) {
        const isWinner = Boolean(
          normalized.winnerId &&
            (normalized.winnerId === sessionId ||
              normalized.winnerId.toUpperCase() === sessionId.toUpperCase()),
        );

        await prisma.matchPlayer.updateMany({
          where: {
            matchId: roomId,
            sessionId,
          },
          data: {
            score,
            isWinner,
          },
        });
      }

      console.log(
        `[MatchService] Match ${roomId.substring(0, 8)} finalized in DB. Winner: ${normalized.winnerId || "Draw/None"}`,
      );
    } catch (err) {
      console.warn(
        `[MatchService] Could not persist match finish for ${roomId.substring(0, 8)}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  /**
   * Records match abandonment when a game terminates prematurely.
   */
  public static async recordMatchAbandon(roomId: string): Promise<void> {
    try {
      await prisma.match.updateMany({
        where: {
          id: roomId,
          status: { in: ["WAITING", "IN_PROGRESS"] },
        },
        data: {
          status: "ABANDONED",
          endedAt: new Date(),
        },
      });

      console.log(
        `[MatchService] Match ${roomId.substring(0, 8)} marked as ABANDONED in DB`,
      );
    } catch (err) {
      console.warn(
        `[MatchService] Could not record match abandon for ${roomId.substring(0, 8)}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
}
