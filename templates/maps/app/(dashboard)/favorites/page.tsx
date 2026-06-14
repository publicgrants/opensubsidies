import { redirect } from "next/navigation";

// Watchlist is no longer a separate route — it's the "Saved" scope of the
// discover results panel on the home page. Preserve the old URL with a redirect.
export default function FavoritesPage() {
  redirect("/");
}
