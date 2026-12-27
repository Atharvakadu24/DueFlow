import { LandingClient } from "@/components/landing/landing-client";
import { runSyntheticDemoScenario } from "@/lib/demo/synthetic-demo";

export default function HomePage() {
  const initialData = runSyntheticDemoScenario();
  return <LandingClient initialData={initialData} />;
}
