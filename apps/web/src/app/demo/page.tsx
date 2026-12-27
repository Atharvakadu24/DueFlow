import { DemoWorkbench } from "@/components/demo/demo-workbench";
import { runSyntheticDemoScenario } from "@/lib/demo/synthetic-demo";

export default function DemoPage() {
  const initialData = runSyntheticDemoScenario();
  return <DemoWorkbench initialData={initialData} />;
}
