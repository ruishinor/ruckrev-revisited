// Shared tuning constants. Everything that affects scoring or physics lives here
// so the host (browser or Node server) and every client agree.

export const PROTOCOL_VERSION = 1;
export const GAME_NAME = 'RUCK RUSH';

/** Round length in seconds (brief: under 4.5 minutes). */
export const MATCH_SECONDS = 240;
/** Final stretch with a x2 multiplier. */
export const FINAL_PUSH_SECONDS = 30;
export const COUNTDOWN_SECONDS = 3;
export const HOST_TICK_HZ = 20;
export const MAX_PLAYERS = 8;

/**
 * Trail-time compression: one real second on the course is one trail minute,
 * so a 4-minute round is a 4-hour ruck. One world unit is ~16.7 m, which makes
 * the walking speed below read as a realistic ~16 min/mile ruck pace.
 */
export const MI_PER_UNIT = 0.0104;
export const KM_PER_MI = 1.609344;
export const KG_PER_LB = 0.45359237;
export const LB_PER_KG = 1 / KG_PER_LB;

export type Unit = 'lb' | 'kg';
export const LB_WEIGHTS = [10, 20, 30, 45] as const;
export const KG_WEIGHTS = [5, 10, 15, 20] as const;
export const WEIGHT_LABELS = ['Light', 'Standard', 'Heavy', 'Beast'] as const;

/** Body weight a buddy carry adds (a teammate, before their own pack). */
export const BUDDY_BODY_LB = 165;

// Movement ----------------------------------------------------------------
export const WALK_SPEED = 6.0; // u/s, ~16:00 min/mi in trail time
export const SPRINT_MUL = 1.6; // ~10:00 min/mi ruck run
export const ACCEL = 16;
export const DECEL = 22;
export const TURN_RATE = 9; // rad/s heading slew

// Stamina -----------------------------------------------------------------
export const STAMINA_MAX = 100;
export const WALK_DRAIN = 0.34; // per second, multiplied by load factor etc.
export const SPRINT_DRAIN = 4.3;
export const REST_REGEN = 9; // standing still
export const BONK_SECONDS = 3;
export const BONK_REGEN = 5;
export const CARRIED_REGEN = 13;
export const MIN_SPRINT_STAMINA = 3;

// Pickups -----------------------------------------------------------------
export const WATER_STAMINA = 30;
export const ELECTRO_STAMINA = 15;
export const ELECTRO_SECONDS = 14;
export const SURGE_SECONDS = 10;
export const PICKUP_RADIUS = 2.4;
export const WATER_RESPAWN = 12;
export const ELECTRO_RESPAWN = 30;

// Hotspots / blisters -----------------------------------------------------
export const HOTSPOT_SECONDS = 8;
export const HOTSPOT_FIX_SECONDS = 1.0;
export const BLISTER_FIX_SECONDS = 2.6;
export const BLISTER_SPEED_MUL = 0.75;
export const BLISTER_DRAIN_MUL = 1.15;

// Flag --------------------------------------------------------------------
export const FLAG_SCORE_MUL = 1.3;
export const FLAG_DRAIN_MUL = 1.15;
export const FLAG_FALL_SECONDS = 1.6;
export const FLAG_CATCH_RADIUS = 8;
export const FLAG_PASS_RADIUS = 9;
export const BURPEE_SECONDS = 3;

// Buddy carry -------------------------------------------------------------
export const CARRY_RADIUS = 4.5;
export const CARRY_SPEED_MUL = 0.6;
export const CARRY_LOW_STAMINA = 40;

// Scoring -----------------------------------------------------------------
export const STREAK_STEP_SECONDS = 10;
export const STREAK_MAX_LEVEL = 6; // x1 + 0.15*level => x1.9
export const STREAK_STEP_BONUS = 0.15;
export const STREAK_STILL_GRACE = 2.5;
export const CHECKPOINT_RADIUS = 8.5;
export const CHECKPOINT_BONUS = 0.4; // * pack lb
export const LAP_BONUS = 3; // * pack lb
export const HOTSPOT_FIX_BONUS = 0.8; // * pack lb
export const FLAG_SAVE_BONUS = 1.5; // * pack lb
export const FLAG_DOWN_PENALTY = 0.8; // * pack lb
export const CADRE_BONUS = 2; // * pack lb

/** Number of rucker character variants (public/models/ruckers/r1..r8); `skin` indexes them. */
export const RUCKER_VARIANTS = 8;

export const TEAM_COLORS = ['#e23b2e', '#2f7fe0'] as const;
export const TEAM_NAMES = ['RED', 'BLUE'] as const;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PEER_PREFIX = 'ruckrush-v1-';
