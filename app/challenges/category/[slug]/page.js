import { redirect } from "next/navigation";

// The old address of a category's page: it's /challenges/<slug> now.
export default async function OldChallengeCategoryPage({ params }) {
  const { slug } = await params;
  redirect(`/challenges/${encodeURIComponent(slug)}`);
}
