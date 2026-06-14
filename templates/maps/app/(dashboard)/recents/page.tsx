import { redirect } from "next/navigation";

// Recently-viewed is no longer a separate route — it's the "Recent" scope of the
// discover results panel on the home page. Preserve the old URL with a redirect.
export default function RecentsPage() {
  redirect("/");
}
