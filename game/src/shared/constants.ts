// Shared tuning constants. Everything that affects scoring or physics lives here
// so the host (browser or Node server) and every client agree.

export const PROTOCOL_VERSION = 2;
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
 * so a 4-minute round is a 4-hour ruck. Distance is compressed by the same
 * factor (one world metre counts as 60 m of trail), so the pace the HUD shows
 * is the pace you see: ruckers move at real walking speed on screen.
 */
export const TRAIL_SCALE = 60;
export const MI_PER_UNIT = TRAIL_SCALE / 1609.344;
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
// Real rucking paces (art/STYLE.md, section 5). The march standard of the US Army
// (12 mi in 3 h) and the British Army (8 mi in 2 h) is 15:00 min/mile, and GORUCK
// coaches 15-20 min/mile. The ruck shuffle (short, quick, low steps) is the
// fastest gait under load: a burst, never a run. In code, "sprint" means it.
export const WALK_SPEED = 1.85; // m/s at full stick: 20 lb on trail reads ~15:00 min/mi
export const SHUFFLE_MUL = 1.25; // ruck shuffle: 20 lb on trail ~12:00 min/mi
export const ACCEL = 5;
export const DECEL = 8;
export const TURN_RATE = 9; // rad/s heading slew

// Stamina -----------------------------------------------------------------
export const STAMINA_MAX = 100;
export const WALK_DRAIN = 0.34; // per second, multiplied by load factor etc.
export const SHUFFLE_DRAIN = 3.4;
/** Continuous shuffle past this many seconds breaks form: the drain starts to climb. */
export const SHUFFLE_FORM_SECONDS = 8;
/** Drain multiplier once form has fully broken down (8 s after it starts to slip). */
export const SHUFFLE_FORM_MAX = 2;
export const REST_REGEN = 9; // standing still
export const BONK_SECONDS = 3;
export const BONK_REGEN = 5;
export const CARRIED_REGEN = 13;
export const MIN_SHUFFLE_STAMINA = 3;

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
/** Cadre time hack: cover this much trail inside the window (one mile under 13:30). */
export const HACK_MILES = 1;
export const HACK_SECONDS = 13.5;

/** Number of rucker character variants (public/models/ruckers/r1..r8); `skin` indexes them. */
export const RUCKER_VARIANTS = 8;

export const TEAM_COLORS = ['#e23b2e', '#2f7fe0'] as const;
export const TEAM_NAMES = ['RED', 'BLUE'] as const;

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PEER_PREFIX = 'ruckrush-v2-';
