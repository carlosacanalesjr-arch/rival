// Every line of copy about what "Kairos" means lives here, so it can be edited in one place.
// Change any text below and the app picks it up; nothing else needs to change.
//
// Where each piece shows up:
//   intro          the one-time screen after signup and the agreements (/meaning)
//   about          Settings > About Kairos (/about)
//   challengeStart the small line at the bottom of a challenge that hasn't started yet
//   completion     the message on a challenge's earned-badge banner
//   splashLines    the line under the logo on the loading screen (one per app load, in turn)

export const KAIROS_COPY = {
  intro: {
    title: "KAIROS (kai·ros)",
    subtitle: "Greek for 'the right moment.'",
    text: "There's time that just passes, and there's the moment you decide to show up. No waiting for Monday. No excuses. Your moment is now.",
    button: "Let's work",
  },

  about: {
    // The row in Settings and the page's header.
    title: "About Kairos",
    text: "Kairos means 'the right moment.' We built this app for people who are done waiting on the perfect time. Here, you train, you compete, you hold yourself accountable, and you show up for the people next to you. Every rep, every mile, every check-in is you choosing your moment.",
  },

  // {day} is replaced with the challenge's real start day: "Monday" for weekly challenges,
  // "Jan 1" for the rest.
  challengeStart: "Your moment starts {day}. Show up.",

  completion: "You showed up. Moment taken.",

  splashLines: ["No excuses. Just work.", "Show up. Log it. Own it.", "The right time is now."],
};

// "Your moment starts Monday. Show up."
export function challengeStartLine(day) {
  return KAIROS_COPY.challengeStart.replace("{day}", day);
}
