// Multiple attempts on competitive (video) challenges. No "use client": the server and the app
// share it.
//
// Members can submit as many attempts as they like until the challenge ends; only their best
// counts (most reps/meters, or the fastest time for a for-time test). Every attempt needs a new
// one-time code. When an attempt beats the best, it becomes the result (a new video, a new review)
// and the old video is deleted straight away; the old score is kept as a small record. When it
// doesn't, the new video is deleted and the best stays. A tie keeps the earlier result.
// Finish points (the pending points) are paid once per challenge, not per attempt.

// The most past attempts kept on one record.
export const MAX_PAST_ATTEMPTS = 50;

export const ATTEMPTS_RULE = "Submit as many attempts as you like before it ends: only your best counts, and each attempt needs a new code.";

export const ATTEMPT_WARNING =
  "Heads up: only your best result counts. If this attempt beats your current best, your previous result and video will be deleted. If it doesn't, your best stays.";

// Does the member have a result that a new attempt has to beat?
export const hasBest = (p) => p?.score != null;

// Does `score` beat `best`? Strictly better; a tie keeps the earlier result.
export function beatsBest(challenge, score, best) {
  if (best == null) return true;
  return challenge?.lowerIsBetter ? score < best : score > best;
}

// Attempts so far (records from before attempts were counted: 1 if they have a result).
export const attemptCount = (p) => (Number.isInteger(p?.attempts) ? p.attempts : hasBest(p) ? 1 : 0);

export function addPastAttempt(p, entry) {
  return [...(Array.isArray(p?.pastAttempts) ? p.pastAttempts : []), entry].slice(-MAX_PAST_ATTEMPTS);
}
