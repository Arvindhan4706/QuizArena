/**
 * Survival Arena Mode:
 * Every player starts with a set number of lives (default 3).
 * Wrong answers cost 1 life.
 * Reaching 0 lives marks the player as ELIMINATED (spectator mode).
 * Eliminated players cannot answer further questions.
 * Last surviving player or top score among survivors wins!
 */
import { isCorrectAnswer } from '../schemas.mjs';

export class SurvivalArenaEngine {
  constructor(room) {
    this.room = room;
    this.id = 'survival';
    this.name = 'Survival Arena';
    this.initialLives = room.modeSettings?.initialLives || 3;
  }

  initPlayer(player) {
    player.score = 0;
    player.lives = this.initialLives;
    player.eliminated = false;
    player.eliminatedAt = null;
  }

  onQuestionStart() {
    // Check if sudden death condition met
  }

  canAnswer(player) {
    return !player.eliminated && player.lives > 0;
  }

  scoreAnswer(player, answerIndex, question, elapsedRatio) {
    if (player.eliminated || player.lives <= 0) {
      return {
        isCorrect: false,
        points: 0,
        eliminated: true,
        livesRemaining: 0,
      };
    }

    const isCorrect = isCorrectAnswer(question, answerIndex);
    if (!isCorrect) {
      player.lives = Math.max(0, player.lives - 1);
      if (player.lives === 0) {
        player.eliminated = true;
        player.eliminatedAt = this.room.questionIndex;
      }
      return {
        isCorrect: false,
        points: 0,
        livesLost: 1,
        livesRemaining: player.lives,
        eliminated: player.eliminated,
      };
    }

    const clampedRatio = Math.max(0, Math.min(1, elapsedRatio));
    const speedBonus = Math.round(30 * clampedRatio);
    const hintPenalty = this.room.hintsUsed[player.id] ? 20 : 0;
    const points = Math.max(0, 100 + speedBonus - hintPenalty);

    player.score += points;

    return {
      isCorrect: true,
      points,
      livesRemaining: player.lives,
      eliminated: false,
    };
  }

  onQuestionLock() {
    // Check players who did NOT answer - they also lose 1 life!
    for (const player of this.room.players.values()) {
      if (!player.eliminated && !this.room.answers[player.id]) {
        player.lives = Math.max(0, player.lives - 1);
        if (player.lives === 0) {
          player.eliminated = true;
          player.eliminatedAt = this.room.questionIndex;
        }
      }
    }
  }

  getSurvivingCount() {
    let count = 0;
    for (const player of this.room.players.values()) {
      if (!player.eliminated && player.lives > 0) count += 1;
    }
    return count;
  }

  decorateSnapshot(snapshot) {
    const survivors = this.getSurvivingCount();
    const allEliminated = this.room.players.size > 0 && survivors === 0;
    const soleSurvivor = this.room.players.size > 1 && survivors === 1;

    snapshot.modeDetails = {
      type: 'survival',
      badge: '🛡️ Survival Arena',
      description: 'Start with 3 lives. Wrong answers or timeouts cost 1 life. Survive to win!',
      survivorsCount: survivors,
      initialLives: this.initialLives,
      allEliminated,
      soleSurvivor,
    };
    return snapshot;
  }

  decoratePlayer(player, playerView) {
    playerView.lives = player.lives ?? this.initialLives;
    playerView.eliminated = Boolean(player.eliminated);
    playerView.isSpectator = Boolean(player.eliminated);
    return playerView;
  }
}
