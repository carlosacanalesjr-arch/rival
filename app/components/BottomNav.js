"use client";

import { useRouter, usePathname } from "next/navigation";

const items = [
  {
    key: "home",
    label: "Home",
    href: "/",
    icon: (
      <path d="M3 11.5 12 4l9 7.5M5 10v9.5a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V10" strokeLinecap="round" strokeLinejoin="round" />
    ),
  },
  {
    key: "explore",
    label: "Explore",
    href: "/explore",
    icon: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm3.5-13.5-2 5.5-5.5 2 2-5.5 5.5-2Z" strokeLinecap="round" strokeLinejoin="round" />,
  },
  {
    key: "challenges",
    label: "Challenges",
    href: "/challenges",
    icon: <path d="M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 3M17 6h3a3 3 0 0 1-3 3" strokeLinecap="round" strokeLinejoin="round" />,
  },
  {
    key: "programs",
    label: "Programs",
    href: "/programs",
    icon: <path d="M8 4v3M16 4v3M4 9h16M6 4h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" strokeLinecap="round" strokeLinejoin="round" />,
  },
  {
    key: "shop",
    label: "Shop",
    href: "/shop",
    icon: <path d="M5 8h14l-1 12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 8Zm4 0V6a3 3 0 0 1 6 0v2" strokeLinecap="round" strokeLinejoin="round" />,
  },
  {
    key: "profile",
    label: "Profile",
    href: "/profile/you",
    icon: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0" strokeLinecap="round" strokeLinejoin="round" />,
  },
];

// `wide` matches screens whose content widens on desktop (ChallengesScreen: max-w-3xl at lg+), so
// the nav lines up with the page above it instead of sitting as a narrow strip under it.
export default function BottomNav({ wide = false }) {
  const router = useRouter();
  const pathname = usePathname();

  // Profile's href points at "/profile/you" (there's no separate "my profile" route in this
  // mock app), but the tab should still read as active on any athlete's profile page —
  // otherwise viewing someone else's profile (e.g. /profile/maya) left no tab highlighted.
  const isItemActive = (item) => {
    if (item.href === "/") return pathname === "/";
    if (item.key === "profile") return pathname.startsWith("/profile");
    return pathname.startsWith(item.href);
  };

  return (
    // fixed, not sticky: sticky only "sticks" within the extra height of its own containing
    // block, and every caller wraps this in a div sized exactly to the nav's own height (no
    // slack for it to stick within) — so it just scrolled away with the page. fixed pins it
    // to the viewport outright; mx-auto + max-w-md keeps it aligned with the app's centered
    // mobile-width column instead of spanning the full viewport on wider screens.
    <nav className={`fixed inset-x-0 bottom-0 z-30 mx-auto flex w-full max-w-md ${wide ? "lg:max-w-3xl" : ""} items-center justify-around border-t border-border-subtle bg-background/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur`}>
      {items.map((item) => {
        const isActive = isItemActive(item);
        return (
          <button
            key={item.key}
            onClick={() => router.push(item.href)}
            className="flex flex-col items-center gap-1 px-3 py-1"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke={isActive ? "#ff1f3d" : "#7a7a7a"}
              strokeWidth="2"
            >
              {item.icon}
            </svg>
            <span
              className={`text-[10px] font-medium ${
                isActive ? "text-rival-red" : "text-muted-2"
              }`}
            >
              {item.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
