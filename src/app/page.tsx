import { redirect } from "next/navigation";

// The home address sends people to their dashboard; sign-in is enforced there.
export default function HomePage() {
  redirect("/dashboard");
}
