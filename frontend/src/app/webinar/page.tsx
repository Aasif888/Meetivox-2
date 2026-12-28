import { redirect } from "next/navigation";

// Keep the previously shared product URL pointing to the combined homepage.
// Registration and join routes under /webinar/[slug] are unchanged.
export default function WebinarOverviewPage() {
  redirect("/#webinars");
}
