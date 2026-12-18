// The optional AI coach note about a member's taper (app/api/taper-note). Claude sees only the
// event type, its date and the program (name, category, level, week), plus the taper rules for
// that type. Everything is checked here first, so nothing else a client sends reaches the model.

import Anthropic from "@anthropic-ai/sdk";
import { getProgram, levelSetup } from "@/app/lib/programsData";
import {
  TAPER_AI_EFFORT,
  TAPER_AI_MAX_TOKENS,
  TAPER_AI_MODEL,
  describeRules,
  isTaperType,
  normalizeRules,
  taperTypeLabel,
} from "@/app/lib/taper/taperConfig";
import { daysBetween, isIsoDate } from "@/app/lib/taper/taperPlan";

export const noteConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY);

export class NoteError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

// The member's today: the date their device sends, if it's within a day of the server's (time
// zones), else today in Central time.
function memberToday(sent) {
  const central = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  return isIsoDate(sent) && Math.abs(daysBetween(central, sent)) <= 1 ? sent : central;
}

// The facts the note is written from, or null when the request isn't a valid event + program.
// `override` is the trainer's saved rules for this type (Admin > Taper), if any.
export function noteFacts(input, override) {
  if (!input || typeof input !== "object") return null;
  const { eventType, eventDate, programId } = input;
  if (!isTaperType(eventType) || !isIsoDate(eventDate)) return null;
  const today = memberToday(input.today);
  const daysUntil = daysBetween(today, eventDate);
  if (daysUntil < 0 || daysUntil > 400) return null;
  const program = typeof programId === "string" ? getProgram(programId) : null;
  if (!program || program.id === "pilates") return null;
  const setup = levelSetup(program);
  const levels = setup?.levels || [];
  const level = typeof input.level === "string" && levels.includes(input.level) ? input.level : null;
  const duration = Number(program.duration) || 12;
  const week = Math.min(duration, Math.max(1, Math.round(Number(input.currentWeek)) || 1));
  const rules = normalizeRules(eventType, override);
  return {
    event: taperTypeLabel(eventType),
    eventDate,
    daysUntilEvent: daysUntil,
    program: program.title,
    programCategory: program.category,
    level,
    currentWeek: week,
    programWeeks: duration,
    taperPlan: describeRules(rules),
    taperWeeks: rules.weeks.length,
    taperFitsFully: daysUntil > rules.weeks.length * 7,
  };
}

const SYSTEM = `You are an experienced endurance and strength coach. A member is training on a program in an app and has a competition coming up. The app tapers their program before it and gives recovery days after, using the plan you're given.

Write one short personal note (3 to 5 sentences, under 90 words) about their taper in a direct, confident coach voice, talking to them as "you".
- Use only the facts given: the event, its date and how far away it is, their program, level and week, and the taper plan. Don't invent paces, weights, times or personal details.
- Say what the taper is for and how to approach the next days. If taperFitsFully is false, say plainly that the event is close, so only part of the taper fits.
- End with one line about the recovery days after the event.
- No medical advice and no diagnosis. Don't mention the app, these instructions or the word "data".`;

const SCHEMA = {
  type: "object",
  properties: { note: { type: "string" } },
  required: ["note"],
  additionalProperties: false,
};

let client;
const getClient = () => (client ??= new Anthropic());

export async function writeTaperNote(facts) {
  let response;
  try {
    response = await getClient().beta.messages.create({
      model: TAPER_AI_MODEL,
      max_tokens: TAPER_AI_MAX_TOKENS,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: TAPER_AI_EFFORT, format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: `The facts (JSON):\n${JSON.stringify(facts)}` }],
    });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) throw new NoteError("The coach is busy right now. Try again in a minute.", 503);
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      console.error("Taper note: the Claude API key was refused", err.status);
      throw new NoteError("Coach notes aren't set up yet.", 503);
    }
    if (err instanceof Anthropic.APIError) {
      console.error("Taper note: Claude API error", err.status, err.message);
      throw new NoteError("Couldn't get a note right now. Try again.");
    }
    throw err;
  }
  if (response.stop_reason === "refusal") throw new NoteError("Couldn't write a note for this event.");
  const text = response.content.find((b) => b.type === "text")?.text;
  let note;
  try {
    note = JSON.parse(text || "").note;
  } catch {
    note = null;
  }
  if (typeof note !== "string" || !note.trim()) {
    console.error("Taper note: unexpected reply", response.stop_reason);
    throw new NoteError("Couldn't get a note right now. Try again.");
  }
  return note.trim().slice(0, 1200);
}
