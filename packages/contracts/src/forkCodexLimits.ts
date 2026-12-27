import * as Schema from "effect/Schema";

export const MAX_CODEX_SUBAGENTS = 256;
const limit = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_CODEX_SUBAGENTS }));

export const ForkCodexLimits = Schema.Struct({
  enabled: Schema.Boolean,
  low: limit,
  medium: limit,
  high: limit,
  xhigh: limit,
  max: limit,
  ultra: limit,
  persistent: limit,
});

export const DEFAULT_CODEX_LIMITS: typeof ForkCodexLimits.Type = {
  enabled: false,
  low: 3,
  medium: 3,
  high: 3,
  xhigh: 6,
  max: 16,
  ultra: 32,
  persistent: 3,
};
